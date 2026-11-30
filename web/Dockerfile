# ---- compilação das duas interfaces ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY angular.json tsconfig.json ./
COPY projects ./projects
RUN npx ng build viewer --configuration production \
 && npx ng build admin --configuration production

# ---- servidor ----
FROM nginx:1.27-alpine
RUN apk add --no-cache tzdata curl
COPY --from=build /app/dist/viewer/browser /usr/share/nginx/html/viewer
COPY --from=build /app/dist/admin/browser  /usr/share/nginx/html/admin
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=5 \
  CMD curl -fsS http://127.0.0.1/ >/dev/null || exit 1
