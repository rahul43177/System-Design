FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY tsconfig.json ./
COPY services ./services
COPY workers ./workers
COPY libs ./libs
COPY infra ./infra
COPY apps ./apps

EXPOSE 3001 3002 3003 3004 3005 3006 3000
