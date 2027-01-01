# The machine a pull request is opened on. The browser's version is the one in
# package-lock.json: the workflow app-image.yml passes it.
ARG PLAYWRIGHT
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT}-noble
WORKDIR /vibegarden
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src src
COPY scripts scripts
COPY test/corpus test/corpus
COPY service/worker service/worker
ENV HOME=/tmp/home
RUN mkdir -p /tmp/home
WORKDIR /tmp
CMD ["node", "/vibegarden/service/worker/run.mjs"]
