# Library Booking System on AWS

A cloud-native library booking app built for our Cloud Computing major project. Students browse the library's books, book a copy for pickup, and view or cancel their bookings.

## What's in this repo

- `frontend/` – the web page and its Dockerfile (nginx)
- `api/` – the Node.js API and its Dockerfile
- `lambda/report/` – the daily report Lambda function
- `.github/workflows/deploy.yml` – the CI/CD pipeline (GitHub Actions)
- `ecs/` – the ECS task definition

## Running it locally

```
docker compose up --build
```

Then open http://localhost:8080
