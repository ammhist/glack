FROM node:22-alpine

WORKDIR /app

# Install dependencies into the image layer.
# The docker-compose anonymous volume for node_modules will be initialized
# from this layer, keeping host source mounts from clobbering it.
COPY package.json package-lock.json ./
RUN npm ci

EXPOSE 3100

CMD ["npm", "run", "dev"]
