FROM node:20-alpine
WORKDIR /app
COPY package.json server.js ./
COPY config ./config
COPY src ./src
COPY public ./public
ENV HOST=0.0.0.0 PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
