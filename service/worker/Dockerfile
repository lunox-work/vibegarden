# The machine a pull request is opened on. The browser's version is the one in
# package-lock.json: the workflow app-image.yml passes it.
ARG PLAYWRIGHT
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT}-noble
# An app that names the computer's own letters (system-ui, monospace) gets
# these: without them this machine has a Chinese font with no bold for both
COPY service/worker/fonts.conf /etc/fonts/conf.d/45-vibegarden.conf
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends fonts-inter && rm -rf /var/lib/apt/lists/* && fc-cache -f
WORKDIR /vibegarden
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY src src
COPY scripts scripts
COPY test/corpus test/corpus
COPY service/worker service/worker
RUN node service/worker/letters.mjs
ENV HOME=/tmp/home
RUN mkdir -p /tmp/home
WORKDIR /tmp
CMD ["node", "/vibegarden/service/worker/run.mjs"]
