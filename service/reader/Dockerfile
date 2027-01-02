# The function that reads a pull request (run.mjs), with the Claude Code it
# asks through. Built by .github/workflows/app-image.yml
FROM public.ecr.aws/lambda/nodejs:22-arm64
ARG CLAUDE=2.1.358
RUN npm install --global --no-audit --no-fund "@anthropic-ai/claude-code@${CLAUDE}" && npm cache clean --force && claude --version
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY src src
COPY scripts/showcase scripts/showcase
COPY service/reader service/reader
# All a function may write to
ENV HOME=/tmp
CMD ["service/reader/run.handler"]
