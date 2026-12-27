FROM node:22-bookworm-slim AS cartography
WORKDIR /tmp/viewer
RUN npm pack cesium@1.148.0 --ignore-scripts --silent && \
    echo '86f01a1e5a9d28029bb8c3c95c160730e3fececa2df617ec29e705ec960b0fce  cesium-1.148.0.tgz' | sha256sum -c - && \
    tar -xzf cesium-1.148.0.tgz package/Build/Cesium package/LICENSE.md

FROM nginx:1.27-alpine
ARG GIT_SHA
LABEL org.opencontainers.image.revision=$GIT_SHA
COPY --from=cartography /tmp/viewer/package/Build/Cesium/ /usr/share/nginx/html/assets/vendor/cesium-1.148/
COPY --from=cartography /tmp/viewer/package/LICENSE.md /usr/share/nginx/html/assets/vendor/cesium-1.148/LICENSE.md

# Build the Tasaciones 2027 web frontend from the repository root.
COPY frontend/index.html /usr/share/nginx/html/index.html
COPY frontend/app/ /usr/share/nginx/html/app/
COPY frontend/pages/ /usr/share/nginx/html/pages/
COPY frontend/assets/ /usr/share/nginx/html/assets/
COPY infrastructure/nginx.conf /etc/nginx/conf.d/default.conf

# Los ficheros del repo pueden venir 600/700; nginx debe poder leerlos.
RUN chmod -R a+rX /usr/share/nginx/html /etc/nginx/conf.d/default.conf
RUN case "$GIT_SHA" in (*[!0-9a-f]*|'') printf '{"gitSha":null}\n';; (*) printf '{"gitSha":"%s"}\n' "$GIT_SHA";; esac > /usr/share/nginx/html/version.json

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
