FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# The checkout may be readable by its owner only, and the app doesn't run as that user.
RUN npm run build && chmod -R a+rX .next public scripts next.config.mjs package*.json
FROM node:22-alpine
RUN apk add --no-cache su-exec
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/next.config.mjs ./
COPY --from=build /app/scripts ./scripts
EXPOSE 3000
# Starts as root only to hand the data folder to the "node" user, then drops to that user.
CMD ["sh", "scripts/start.sh"]
