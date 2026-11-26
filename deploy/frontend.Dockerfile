FROM node:24-alpine AS build
WORKDIR /workspace

RUN corepack enable && corepack prepare pnpm@12.4.1 --activate

COPY contracts/platform ./contracts/platform
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./frontend/
RUN pnpm --dir frontend install --frozen-lockfile --offline || pnpm --dir frontend install --frozen-lockfile

COPY frontend ./frontend

ARG VITE_API_MODE=live
ENV VITE_API_MODE=${VITE_API_MODE}

RUN pnpm --dir frontend run openapi:check && pnpm --dir frontend run build

FROM nginx:1.27-alpine AS runtime
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/frontend/dist /usr/share/nginx/html

EXPOSE 80
