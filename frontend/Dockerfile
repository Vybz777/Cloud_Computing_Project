# Frontend container: static web page served by nginx
FROM nginx:1.27-alpine

# Where nginx should forward /api requests (overridden in docker compose)
ENV API_HOST=localhost:3000

# nginx fills in ${API_HOST} from this template when the container starts
COPY default.conf.template /etc/nginx/templates/default.conf.template

COPY index.html style.css app.js /usr/share/nginx/html/

EXPOSE 80
