# eYatra customer web, operations admin and CMS SPAs, served by nginx. API is reverse-proxied on /api.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
COPY apps/web/package.json apps/web/
COPY apps/admin/package.json apps/admin/
COPY apps/cms/package.json apps/cms/
RUN npm ci --workspace @eyatra/web --workspace @eyatra/admin --workspace @eyatra/cms --include-workspace-root
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/ui packages/ui
COPY apps/web apps/web
COPY apps/admin apps/admin
COPY apps/cms apps/cms
# The web build also bundles the admin console source for /preview/admin (enabled only with VITE_DESIGN_PREVIEW=true).
RUN npm run build --workspace @eyatra/web && npm run build --workspace @eyatra/admin && npm run build --workspace @eyatra/cms

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /srv/web
COPY --from=build /app/apps/admin/dist /srv/admin
COPY --from=build /app/apps/cms/dist /srv/cms
EXPOSE 8080 8081 8082
