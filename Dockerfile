FROM node:22-slim
WORKDIR /app
COPY server.js package.json ./
COPY lib ./lib
COPY public ./public
ENV NODE_ENV=production PORT=3000 DB_PATH=/data/dailyflow.db
VOLUME /data
EXPOSE 3000
USER node
CMD ["node","--disable-warning=ExperimentalWarning","server.js"]
