FROM alpine:3.25
# upgrade trae los parches de seguridad que la imagen base todavía no incluye.
RUN apk upgrade --no-cache && apk add --no-cache git-daemon
USER 65532
ENTRYPOINT ["git", "daemon", "--reuseaddr", "--export-all", "--base-path=/repos", "/repos"]
