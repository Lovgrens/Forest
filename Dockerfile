FROM node:18-slim
WORKDIR /usr/src/app

# install dependencies
COPY package.json package.json
RUN npm install --production

# copy app
COPY . .

EXPOSE 3000
CMD ["node", "app.js"]
