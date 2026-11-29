FROM oven/bun:1.4.4 AS build

WORKDIR /app

COPY package.json bun.lock ./
COPY packages/store/package.json ./packages/store/package.json
COPY packages/tui/package.json ./packages/tui/package.json
COPY packages/daemon/package.json ./packages/daemon/package.json
COPY packages/web/package.json ./packages/web/package.json
RUN bun install --frozen-lockfile

COPY . .
RUN bun run --cwd packages/web build

FROM oven/bun:1.4.4 AS runtime

ARG OMO_AI_VERSION=5.1.79
ENV HOME=/home/bun
ENV BUN_INSTALL=/home/bun/.bun
ENV OMO_DAEMONIC_HOME=/var/lib/omo-daemonic
ENV PATH=/home/bun/.bun/bin:${PATH}

USER root
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends git procps socat \
  && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /home/bun/.bun /var/lib/omo-daemonic/agents/local \
  && chown -R bun:bun /home/bun/.bun /var/lib/omo-daemonic

RUN bun add --global "omo-ai@${OMO_AI_VERSION}"
RUN chown -R bun:bun /home/bun/.bun
COPY --from=build --chown=bun:bun /app/package.json ./package.json
COPY --from=build --chown=bun:bun /app/node_modules ./node_modules
COPY --from=build --chown=bun:bun /app/packages ./packages
COPY --from=build --chown=bun:bun /app/docker/loopback.example.jsonc /var/lib/omo-daemonic/config.jsonc

VOLUME ["/var/lib/omo-daemonic"]
EXPOSE 8787
STOPSIGNAL SIGTERM

USER bun
ENTRYPOINT ["bun", "run", "--cwd", "packages/daemon", "src/cli/main.ts"]
CMD ["serve"]
