# Se construye desde la raíz del repo, porque la web lee los archivos de labs/ y .github/.
FROM node:26-alpine AS build
WORKDIR /repo/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY .github /repo/.github
COPY labs /repo/labs
COPY web ./
RUN npm run build

# "slim" trae solo nginx: menos programas, menos vulnerabilidades.
FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim
USER root
# Aplica los parches publicados después de que se creó la imagen base.
RUN apk upgrade --no-cache
USER 101
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/web/dist /usr/share/nginx/html
