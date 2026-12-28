FROM node:24-alpine
WORKDIR /app
COPY package.json index.js ./
COPY lib ./lib
COPY web ./web
COPY test ./test
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1
CMD ["node", "index.js"]
