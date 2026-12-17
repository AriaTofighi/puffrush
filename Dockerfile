FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY *.js ./
COPY public/ ./public/
USER node
ENV NODE_ENV=production
EXPOSE 8800
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD node -e "fetch('http://127.0.0.1:8800/healthz').then(r=>process.exit(r.ok?0:1))"
CMD ["node", "server.js"]
