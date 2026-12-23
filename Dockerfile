FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
# The deploy script passes the release commit so the server can serve its
# files under an immutable per-release path; a local build leaves it empty.
ARG SCHEMATICA_RELEASE=
ENV SCHEMATICA_RELEASE=$SCHEMATICA_RELEASE
COPY package.json index.html guide.html welcome.html view.html ./
COPY server ./server
COPY src ./src
COPY css ./css
COPY vendor ./vendor
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node server/healthcheck.js
CMD ["node", "server/index.js"]
