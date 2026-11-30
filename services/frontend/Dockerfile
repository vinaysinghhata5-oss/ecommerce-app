# Mainline (nginx.org-recommended) gets security fixes first; 1.30 stable image
# still shipped nginx 1.30.6 with 6 HIGH/CRITICAL CVEs fixed in 1.30.7.
FROM nginxinc/nginx-unprivileged:1.31-alpine
# Pull Alpine security fixes released after the upstream base image was built
# (base images lag behind distro patches; the CI Trivy gate catches the gap).
USER root
# hadolint ignore=DL3017
RUN apk upgrade --no-cache
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY public/ /usr/share/nginx/html/
USER 101
EXPOSE 8080
