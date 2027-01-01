# The GitHub App, hosted: app.vibegarden.prod.site
#
#   GitHub ─▶ API Gateway ─▶ web (function: checks the signature,  ─▶ queue ─▶ work (function: the app's key)
#                                 and hands out the pictures)                    │  ▲
#                                    a machine for each pull request (Fargate) ◀─┘  │
#                                    └─▶ one file into the bucket ─▶ queue ─────────┘
#   a person ─▶ API Gateway ─▶ app (function: the pages, signing in, and what the pages ask)
#
# Run through service/deploy.mjs. No account's number and no secret is in here:
# they are in SSM, written by service/register.mjs, deploy.mjs and a person.
# Spec: docs/specs/2027-01-01-github-app-design.md

terraform {
  required_version = ">= 1.11.0"
  required_providers {
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
  backend "s3" {}
}

provider "aws" {
  region = "us-east-1"
  default_tags {
    tags = { Project = "vibegarden-app" }
  }
}

variable "domain" {
  type    = string
  default = "app.vibegarden.prod.site"
}

variable "zone" {
  type    = string
  default = "prod.site"
}

variable "allowed" {
  description = "Whose repositories are shown. Others are told it isn't open to everyone yet."
  type        = list(string)
  default     = ["lunox-work"]
}

variable "reads" {
  description = "Whose pull requests a model reads too. It is asked through the Claude Code sign-in of the person who owns them, which Anthropic allows for no one else's: others need a key of the API first."
  type        = list(string)
  default     = ["lunox-work"]
  validation {
    condition     = alltrue([for owner in var.reads : owner == "lunox-work"])
    error_message = "The reader's sign-in is for lunox-work's own repositories alone. Give it a key of the API before it reads anybody else's."
  }
}

variable "reader" {
  description = "The reader's image by its digest (deploy.mjs looks it up). Empty until there is one: nothing is read then."
  type        = string
  default     = ""
}

variable "front" {
  description = "The folder with the front's files (deploy.mjs makes it)."
  type        = string
}

variable "app" {
  description = "The folder with the app's pages and its function (deploy.mjs makes it)."
  type        = string
}

data "aws_caller_identity" "me" {}
data "aws_route53_zone" "site" { name = var.zone }

locals {
  name    = "vibegarden-app"
  account = data.aws_caller_identity.me.account_id
  secrets = "/${local.name}"
  params  = "arn:aws:ssm:us-east-1:${local.account}:parameter${local.secrets}"
}

# ---- bucket: runs' results, what was done, and the pictures ----------------------

resource "aws_s3_bucket" "files" { bucket = "${local.name}-${local.account}" }

resource "aws_s3_bucket_public_access_block" "files" {
  bucket                  = aws_s3_bucket.files.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "files" {
  bucket = aws_s3_bucket.files.id
  dynamic "rule" {
    for_each = { "in/" = 1, "read/" = 1, "runs/" = 2 }
    content {
      id     = rule.key
      status = "Enabled"
      filter { prefix = rule.key }
      expiration { days = rule.value }
    }
  }
}

resource "aws_s3_bucket_notification" "came" {
  bucket = aws_s3_bucket.files.id
  queue {
    queue_arn     = aws_sqs_queue.work.arn
    events        = ["s3:ObjectCreated:*"]
    filter_prefix = "in/"
  }
  depends_on = [aws_sqs_queue_policy.work]
}

# ---- queue -------------------------------------------------------------------------

resource "aws_sqs_queue" "lost" {
  name                      = "${local.name}-lost"
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "work" {
  name                       = local.name
  visibility_timeout_seconds = 360
  message_retention_seconds  = 86400
  redrive_policy             = jsonencode({ deadLetterTargetArn = aws_sqs_queue.lost.arn, maxReceiveCount = 4 })
}

resource "aws_sqs_queue_policy" "work" {
  queue_url = aws_sqs_queue.work.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "s3.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.work.arn
      Condition = { ArnEquals = { "aws:SourceArn" = aws_s3_bucket.files.arn }, StringEquals = { "aws:SourceAccount" = local.account } }
    }]
  })
}

# ---- the two functions -----------------------------------------------------------------

data "archive_file" "front" {
  type        = "zip"
  source_dir  = var.front
  output_path = "${var.front}.zip"
}

locals {
  functions = {
    web  = { memory = 256, timeout = 10 }
    work = { memory = 512, timeout = 60 }
  }
}

resource "aws_iam_role" "front" {
  for_each = local.functions
  name     = "${local.name}-${each.key}"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_cloudwatch_log_group" "front" {
  for_each          = local.functions
  name              = "/aws/lambda/${local.name}-${each.key}"
  retention_in_days = 30
}

resource "aws_iam_role_policy" "web" {
  name = "web"
  role = aws_iam_role.front["web"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.front["web"].arn}:*" },
      { Effect = "Allow", Action = "ssm:GetParameter", Resource = "${local.params}/webhook-secret" },
      { Effect = "Allow", Action = "sqs:SendMessage", Resource = aws_sqs_queue.work.arn },
      { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.files.arn}/p/*" },
    ]
  })
}

resource "aws_iam_role_policy" "work" {
  name = "work"
  role = aws_iam_role.front["work"].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.front["work"].arn}:*" },
      { Effect = "Allow", Action = "ssm:GetParameter", Resource = ["${local.params}/id", "${local.params}/key"] },
      { Effect = "Allow", Action = ["sqs:SendMessage", "sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"], Resource = aws_sqs_queue.work.arn },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"], Resource = "${aws_s3_bucket.files.arn}/*" },
      # Without it a file that isn't there reads as one it may not see
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.files.arn },
      { Effect = "Allow", Action = "ecs:RunTask", Resource = "${aws_ecs_task_definition.worker.arn_without_revision}:*", Condition = { ArnEquals = { "ecs:cluster" = aws_ecs_cluster.app.arn } } },
      { Effect = "Allow", Action = ["ecs:StopTask", "ecs:ListTasks"], Resource = "*", Condition = { ArnEquals = { "ecs:cluster" = aws_ecs_cluster.app.arn } } },
      { Effect = "Allow", Action = "lambda:InvokeFunction", Resource = "arn:aws:lambda:us-east-1:${local.account}:function:${local.name}-reader" },
      { Effect = "Allow", Action = "iam:PassRole", Resource = aws_iam_role.start.arn, Condition = { StringEquals = { "iam:PassedToService" = "ecs-tasks.amazonaws.com" } } },
    ]
  })
}

resource "aws_lambda_function" "front" {
  for_each         = local.functions
  function_name    = "${local.name}-${each.key}"
  role             = aws_iam_role.front[each.key].arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "service/front/handler.${each.key}"
  filename         = data.archive_file.front.output_path
  source_code_hash = data.archive_file.front.output_base64sha256
  memory_size      = each.value.memory
  timeout          = each.value.timeout
  environment {
    variables = merge({ QUEUE = aws_sqs_queue.work.url, SECRETS = local.secrets, BUCKET = aws_s3_bucket.files.id }, each.key == "web" ? {} : {
      SITE    = "https://${var.domain}"
      CLUSTER = aws_ecs_cluster.app.arn
      TASK    = aws_ecs_task_definition.worker.family
      SUBNETS = join(",", aws_subnet.out[*].id)
      GROUP   = aws_security_group.out.id
      ALLOWED = join(",", var.allowed)
      READS   = join(",", var.reads)
      READER  = one(aws_lambda_function.reader[*].function_name) == null ? "" : one(aws_lambda_function.reader[*].function_name)
    })
  }
  depends_on = [aws_cloudwatch_log_group.front]
}

# ---- the reader: what a pull request does differently, by a model -----------------------
#
# It reads what strangers wrote, so it is a function of its own: it can read
# the sign-in the model is asked with and write its own answers, and that is all.

resource "aws_ecr_repository" "reader" {
  name                 = "${local.name}-reader"
  image_tag_mutability = "MUTABLE"
}

resource "aws_ecr_lifecycle_policy" "reader" {
  repository = aws_ecr_repository.reader.name
  policy     = jsonencode({ rules = [{ rulePriority = 1, selection = { tagStatus = "untagged", countType = "imageCountMoreThan", countNumber = 2 }, action = { type = "expire" } }] })
}

resource "aws_ecr_repository_policy" "reader" {
  repository = aws_ecr_repository.reader.name
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
      Condition = { StringEquals = { "aws:SourceAccount" = local.account } }
    }]
  })
}

resource "aws_iam_role" "reader" {
  name = "${local.name}-reader"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_cloudwatch_log_group" "reader" {
  name              = "/aws/lambda/${local.name}-reader"
  retention_in_days = 30
}

resource "aws_iam_role_policy" "reader" {
  name = "reader"
  role = aws_iam_role.reader.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.reader.arn}:*" },
      { Effect = "Allow", Action = "ssm:GetParameter", Resource = "${local.params}/reader/claude-token" },
      { Effect = "Allow", Action = "s3:PutObject", Resource = "${aws_s3_bucket.files.arn}/read/*" },
    ]
  })
}

resource "aws_lambda_function" "reader" {
  count         = var.reader == "" ? 0 : 1
  function_name = "${local.name}-reader"
  role          = aws_iam_role.reader.arn
  package_type  = "Image"
  image_uri     = "${aws_ecr_repository.reader.repository_url}@${var.reader}"
  architectures = ["arm64"]
  memory_size   = 2048
  timeout       = 220
  environment {
    variables = { BUCKET = aws_s3_bucket.files.id, TOKEN = "${local.secrets}/reader/claude-token" }
  }
  depends_on = [aws_cloudwatch_log_group.reader, aws_ecr_repository_policy.reader]
}

# One that fails has left its word of it already: the front doesn't want it twice
resource "aws_lambda_function_event_invoke_config" "reader" {
  count                        = var.reader == "" ? 0 : 1
  function_name                = aws_lambda_function.reader[0].function_name
  maximum_retry_attempts       = 0
  maximum_event_age_in_seconds = 120
}

# ---- the app: pages, sign-in, and what the pages ask -----------------------------------
#
# It reads its own secrets (under app/) and what is known of each pull request,
# keeps whether a repository is on, and asks for one to be shown. The app's key
# is not among them, so it can write nothing on GitHub.

data "archive_file" "app" {
  type        = "zip"
  source_dir  = var.app
  output_path = "${var.app}.zip"
}

resource "aws_iam_role" "app" {
  name = "${local.name}-app"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/aws/lambda/${local.name}-app"
  retention_in_days = 30
}

resource "aws_iam_role_policy" "app" {
  name = "app"
  role = aws_iam_role.app.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.app.arn}:*" },
      { Effect = "Allow", Action = "ssm:GetParametersByPath", Resource = ["${local.params}/app", "${local.params}/app/*"] },
      { Effect = "Allow", Action = "sqs:SendMessage", Resource = aws_sqs_queue.work.arn },
      { Effect = "Allow", Action = "s3:GetObject", Resource = ["${aws_s3_bucket.files.arn}/open/*", "${aws_s3_bucket.files.arn}/settings/*"] },
      { Effect = "Allow", Action = "s3:PutObject", Resource = "${aws_s3_bucket.files.arn}/settings/*" },
      # Without it a file that isn't there reads as one it may not see
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.files.arn },
    ]
  })
}

resource "aws_lambda_function" "app" {
  function_name    = "${local.name}-app"
  role             = aws_iam_role.app.arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "server/index.handler"
  filename         = data.archive_file.app.output_path
  source_code_hash = data.archive_file.app.output_base64sha256
  memory_size      = 1024
  timeout          = 25
  environment {
    variables = { QUEUE = aws_sqs_queue.work.url, SECRETS = local.secrets, BUCKET = aws_s3_bucket.files.id, SITE = "https://${var.domain}", ALLOWED = join(",", var.allowed) }
  }
  depends_on = [aws_cloudwatch_log_group.app]
  # Set to start it anew once a secret changed (service/aws.mjs)
  lifecycle { ignore_changes = [description] }
}

resource "aws_lambda_event_source_mapping" "work" {
  event_source_arn = aws_sqs_queue.work.arn
  function_name    = aws_lambda_function.front["work"].arn
  batch_size       = 1
  scaling_config { maximum_concurrency = 2 }
}

# ---- the machine for each pull request ------------------------------------------------------
#
# A network with nothing else of ours on it. Nothing comes in, and only web
# traffic and names go out. The task has no role: there is no key to find.

resource "aws_vpc" "out" {
  cidr_block           = "10.77.0.0/24"
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}

resource "aws_internet_gateway" "out" { vpc_id = aws_vpc.out.id }

resource "aws_subnet" "out" {
  count             = 2
  vpc_id            = aws_vpc.out.id
  cidr_block        = cidrsubnet(aws_vpc.out.cidr_block, 2, count.index)
  availability_zone = ["us-east-1a", "us-east-1b"][count.index]
}

resource "aws_route_table" "out" {
  vpc_id = aws_vpc.out.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.out.id
  }
}

resource "aws_route_table_association" "out" {
  count          = 2
  subnet_id      = aws_subnet.out[count.index].id
  route_table_id = aws_route_table.out.id
}

resource "aws_security_group" "out" {
  name   = "${local.name}-out"
  vpc_id = aws_vpc.out.id
  dynamic "egress" {
    for_each = [80, 443]
    content {
      from_port   = egress.value
      to_port     = egress.value
      protocol    = "tcp"
      cidr_blocks = ["0.0.0.0/0"]
    }
  }
}

resource "aws_ecr_repository" "worker" {
  name                 = "${local.name}-worker"
  image_tag_mutability = "MUTABLE"
}

resource "aws_ecr_lifecycle_policy" "worker" {
  repository = aws_ecr_repository.worker.name
  policy     = jsonencode({ rules = [{ rulePriority = 1, selection = { tagStatus = "untagged", countType = "imageCountMoreThan", countNumber = 2 }, action = { type = "expire" } }] })
}

resource "aws_ecs_cluster" "app" { name = local.name }

resource "aws_cloudwatch_log_group" "worker" {
  name              = "/${local.name}/worker"
  retention_in_days = 14
}

# Fetches the image and writes the log, before and around the task: nothing in
# the task can use it
resource "aws_iam_role" "start" {
  name = "${local.name}-start"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "start" {
  name = "start"
  role = aws_iam_role.start.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"], Resource = aws_ecr_repository.worker.arn },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.worker.arn}:*" },
    ]
  })
}

resource "aws_ecs_task_definition" "worker" {
  family                   = "${local.name}-worker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  # Small: the account's other apps run on the same allowance
  cpu                = 2048
  memory             = 8192
  execution_role_arn = aws_iam_role.start.arn
  runtime_platform {
    cpu_architecture        = "ARM64"
    operating_system_family = "LINUX"
  }
  ephemeral_storage { size_in_gib = 40 }
  container_definitions = jsonencode([{
    name      = "worker"
    image     = "${aws_ecr_repository.worker.repository_url}:live"
    essential = true
    # As AWS gives them back, or each plan would make it anew
    environment     = []
    mountPoints     = []
    portMappings    = []
    volumesFrom     = []
    linuxParameters = { initProcessEnabled = true, capabilities = { add = [], drop = ["ALL"] } }
    # There Node looks "localhost" up as 127.0.0.1 alone while Next listens on
    # ::1. With IPv6 off both say 127.0.0.1
    systemControls   = [{ namespace = "net.ipv6.conf.all.disable_ipv6", value = "1" }]
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.worker.name, awslogs-region = "us-east-1", awslogs-stream-prefix = "run" } }
  }])
}

# ---- its image, built by .github/workflows/app-image.yml -----------------------------------------
#
# GitHub signs a token that says which branch a run is for, and AWS takes it
# for this role. A pull request's says so, and is not taken. The branch's name
# goes by the numbers of the owner and the repository, which nobody can reuse.

data "aws_iam_openid_connect_provider" "github" { url = "https://token.actions.githubusercontent.com" }

variable "builds" {
  description = "The branches whose image is used."
  type        = list(string)
  # The second until it is merged
  default = ["main", "github-app-service"]
}

resource "aws_iam_role" "build" {
  name = "${local.name}-build"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = data.aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = { StringEquals = {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        "token.actions.githubusercontent.com:sub" = [for branch in var.builds : "repo:lunox-work@329222439/vibegarden@1485466222:ref:refs/heads/${branch}"]
      } }
    }]
  })
}

resource "aws_iam_role_policy" "build" {
  name = "build"
  role = aws_iam_role.build.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage"], Resource = [aws_ecr_repository.worker.arn, aws_ecr_repository.reader.arn] },
    ]
  })
}

output "build_role" { value = aws_iam_role.build.arn }

# ---- the address -------------------------------------------------------------------------------

resource "aws_acm_certificate" "app" {
  domain_name       = var.domain
  validation_method = "DNS"
  lifecycle { create_before_destroy = true }
}

resource "aws_route53_record" "proof" {
  for_each = { for o in aws_acm_certificate.app.domain_validation_options : o.domain_name => o }
  zone_id  = data.aws_route53_zone.site.zone_id
  name     = each.value.resource_record_name
  type     = each.value.resource_record_type
  records  = [each.value.resource_record_value]
  ttl      = 300
}

resource "aws_acm_certificate_validation" "app" {
  certificate_arn         = aws_acm_certificate.app.arn
  validation_record_fqdns = [for r in aws_route53_record.proof : r.fqdn]
}

# Not CloudFront: this account may not add to it until AWS has verified it.
# What GitHub shows of a picture it keeps itself, so no cache is missed
resource "aws_apigatewayv2_api" "app" {
  name                         = local.name
  protocol_type                = "HTTP"
  disable_execute_api_endpoint = true
}

resource "aws_apigatewayv2_stage" "app" {
  api_id      = aws_apigatewayv2_api.app.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_burst_limit = 100
    throttling_rate_limit  = 50
  }
}

# Anybody can reach it: a webhook is taken only where GitHub signed it
resource "aws_apigatewayv2_integration" "web" {
  api_id                 = aws_apigatewayv2_api.app.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.front["web"].invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "web" {
  for_each  = toset(["POST /webhook", "GET /p/{name+}"])
  api_id    = aws_apigatewayv2_api.app.id
  route_key = each.key
  target    = "integrations/${aws_apigatewayv2_integration.web.id}"
}

resource "aws_apigatewayv2_integration" "app" {
  api_id                 = aws_apigatewayv2_api.app.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.app.invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "app" {
  api_id    = aws_apigatewayv2_api.app.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.app.id}"
}

resource "aws_lambda_permission" "app" {
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.app.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.app.execution_arn}/*"
}

resource "aws_lambda_permission" "web" {
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.front["web"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.app.execution_arn}/*"
}

resource "aws_apigatewayv2_domain_name" "app" {
  domain_name = var.domain
  domain_name_configuration {
    certificate_arn = aws_acm_certificate_validation.app.certificate_arn
    endpoint_type   = "REGIONAL"
    security_policy = "TLS_1_2"
  }
}

resource "aws_apigatewayv2_api_mapping" "app" {
  api_id      = aws_apigatewayv2_api.app.id
  domain_name = aws_apigatewayv2_domain_name.app.id
  stage       = aws_apigatewayv2_stage.app.id
}

resource "aws_route53_record" "app" {
  zone_id = data.aws_route53_zone.site.zone_id
  name    = var.domain
  type    = "A"
  alias {
    name                   = aws_apigatewayv2_domain_name.app.domain_name_configuration[0].target_domain_name
    zone_id                = aws_apigatewayv2_domain_name.app.domain_name_configuration[0].hosted_zone_id
    evaluate_target_health = false
  }
}

# ---- what it may cost ------------------------------------------------------------------------------

resource "aws_budgets_budget" "app" {
  name         = local.name
  budget_type  = "COST"
  limit_amount = "20"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  cost_filter {
    name   = "TagKeyValue"
    values = ["user:Project$vibegarden-app"]
  }
}

# The route was the web function's until the app had pages
moved {
  from = aws_apigatewayv2_route.web["$default"]
  to   = aws_apigatewayv2_route.app
}
