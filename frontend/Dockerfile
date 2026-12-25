FROM nginx:1.27-alpine

# Bake the public site, private app pages, and static assets into the image.
COPY frontend/index.html /usr/share/nginx/html/index.html
COPY frontend/app/ /usr/share/nginx/html/app/
COPY frontend/pages/ /usr/share/nginx/html/pages/
COPY frontend/assets/ /usr/share/nginx/html/assets/
COPY infrastructure/nginx.conf /etc/nginx/conf.d/default.conf

# Los ficheros del repo pueden venir 600/700; nginx debe poder leerlos.
RUN chmod -R a+rX /usr/share/nginx/html /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
