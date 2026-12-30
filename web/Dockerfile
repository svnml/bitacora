# Se construye desde la raíz del repo, porque la web lee los archivos de labs/.
FROM node:22-alpine AS build
WORKDIR /repo/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY labs /repo/labs
COPY web ./
RUN npm test && npm run build

FROM nginxinc/nginx-unprivileged:1.31.7-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/web/dist /usr/share/nginx/html
