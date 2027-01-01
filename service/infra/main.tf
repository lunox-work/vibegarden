# The GitHub App, hosted: app.vibegarden.prod.site
#
#   GitHub ─▶ CloudFront ─┬─▶ web (function: checks the signature) ─▶ queue ─▶ work (function: the app's key)
#                         └─▶ /p/*: pictures, in the bucket                      │  ▲
#                                    a machine for each pull request (Fargate) ◀─┘  │
#                                    └─▶ one file into the bucket ─▶ queue ─────────┘
#
# Run through service/deploy.mjs. No account's number and no secret is in here:
# the app's id, key and webhook secret are written to SSM by service/register.mjs.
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

variable "playwright" {
  description = "The browser's version, from package-lock.json (deploy.mjs passes it)."
  type        = string
}

variable "front" {
  description = "The folder with the front's files (deploy.mjs makes it)."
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
    for_each = { "in/" = 1, "runs/" = 2 }
    content {
      id     = rule.key
      status = "Enabled"
      filter { prefix = rule.key }
      expiration { days = rule.value }
    }
  }
}

# Only the pictures, and only by way of CloudFront
resource "aws_s3_bucket_policy" "files" {
  bucket = aws_s3_bucket.files.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "cloudfront.amazonaws.com" }
      Action    = "s3:GetObject"
      Resource  = "${aws_s3_bucket.files.arn}/p/*"
      Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.app.arn } }
    }]
  })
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
    })
  }
  depends_on = [aws_cloudwatch_log_group.front]
}

resource "aws_lambda_event_source_mapping" "work" {
  event_source_arn = aws_sqs_queue.work.arn
  function_name    = aws_lambda_function.front["work"].arn
  batch_size       = 1
  scaling_config { maximum_concurrency = 2 }
}

# Anybody can reach it: it answers only what GitHub signed
resource "aws_lambda_function_url" "web" {
  function_name      = aws_lambda_function.front["web"].function_name
  authorization_type = "NONE"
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
    name            = "worker"
    image           = "${aws_ecr_repository.worker.repository_url}:live"
    essential       = true
    linuxParameters = { initProcessEnabled = true, capabilities = { drop = ["ALL"] } }
    # There Node looks "localhost" up as 127.0.0.1 alone while Next listens on
    # ::1. With IPv6 off both say 127.0.0.1
    systemControls   = [{ namespace = "net.ipv6.conf.all.disable_ipv6", value = "1" }]
    logConfiguration = { logDriver = "awslogs", options = { awslogs-group = aws_cloudwatch_log_group.worker.name, awslogs-region = "us-east-1", awslogs-stream-prefix = "run" } }
  }])
}

# ---- its image, built on AWS from a commit on GitHub ------------------------------------------

resource "aws_iam_role" "build" {
  name = "${local.name}-build"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "codebuild.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_cloudwatch_log_group" "build" {
  name              = "/aws/codebuild/${local.name}"
  retention_in_days = 14
}

resource "aws_iam_role_policy" "build" {
  name = "build"
  role = aws_iam_role.build.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.build.arn}:*" },
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage"], Resource = aws_ecr_repository.worker.arn },
    ]
  })
}

resource "aws_codebuild_project" "worker" {
  name          = local.name
  service_role  = aws_iam_role.build.arn
  build_timeout = 30
  artifacts { type = "NO_ARTIFACTS" }
  source {
    type            = "GITHUB"
    location        = "https://github.com/lunox-work/vibegarden.git"
    git_clone_depth = 1
    buildspec       = file("${path.module}/build.yml")
  }
  environment {
    type            = "ARM_CONTAINER"
    compute_type    = "BUILD_GENERAL1_SMALL"
    image           = "aws/codebuild/amazonlinux-aarch64-standard:3.0"
    privileged_mode = true
    environment_variable {
      name  = "IMAGE"
      value = aws_ecr_repository.worker.repository_url
    }
    environment_variable {
      name  = "PLAYWRIGHT"
      value = var.playwright
    }
  }
  logs_config {
    cloudwatch_logs { group_name = aws_cloudwatch_log_group.build.name }
  }
}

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

data "aws_cloudfront_cache_policy" "off" { name = "Managed-CachingDisabled" }
data "aws_cloudfront_cache_policy" "on" { name = "Managed-CachingOptimized" }
data "aws_cloudfront_origin_request_policy" "all" { name = "Managed-AllViewerExceptHostHeader" }
data "aws_cloudfront_response_headers_policy" "safe" { name = "Managed-SecurityHeadersPolicy" }

resource "aws_cloudfront_origin_access_control" "files" {
  name                              = local.name
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_distribution" "app" {
  enabled         = true
  is_ipv6_enabled = true
  http_version    = "http2and3"
  price_class     = "PriceClass_100"
  aliases         = [var.domain]
  comment         = "${local.name}: GitHub's webhooks, and the pictures of comments"

  origin {
    origin_id   = "web"
    domain_name = replace(replace(aws_lambda_function_url.web.function_url, "https://", ""), "/", "")
    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = "https-only"
      origin_ssl_protocols   = ["TLSv1.2"]
    }
  }
  origin {
    origin_id                = "files"
    domain_name              = aws_s3_bucket.files.bucket_regional_domain_name
    origin_access_control_id = aws_cloudfront_origin_access_control.files.id
  }

  default_cache_behavior {
    target_origin_id           = "web"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = data.aws_cloudfront_cache_policy.off.id
    origin_request_policy_id   = data.aws_cloudfront_origin_request_policy.all.id
    response_headers_policy_id = data.aws_cloudfront_response_headers_policy.safe.id
  }
  ordered_cache_behavior {
    path_pattern               = "/p/*"
    target_origin_id           = "files"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = data.aws_cloudfront_cache_policy.on.id
    response_headers_policy_id = data.aws_cloudfront_response_headers_policy.safe.id
  }

  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.app.certificate_arn
    minimum_protocol_version = "TLSv1.2_2021"
    ssl_support_method       = "sni-only"
  }
}

resource "aws_route53_record" "app" {
  for_each = toset(["A", "AAAA"])
  zone_id  = data.aws_route53_zone.site.zone_id
  name     = var.domain
  type     = each.key
  alias {
    name                   = aws_cloudfront_distribution.app.domain_name
    zone_id                = aws_cloudfront_distribution.app.hosted_zone_id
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
