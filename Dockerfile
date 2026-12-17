FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY data ./data
COPY docs ./docs
COPY scripts ./scripts
COPY README.md ./
ENV PORT=8000
EXPOSE 8000
CMD ["node", "src/server.js"]
