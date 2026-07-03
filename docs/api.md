# RayFlow API

Base URL: `/api`

- `GET /flink/jobs`
- `POST /flink/jobs`
- `POST /flink/jobs/{id}/start`
- `POST /flink/jobs/submit`
- `POST /flink/jobs/{id}/cancel`
- `POST /flink/jobs/{id}/savepoints`
- `GET /flink/clusters`
- `GET /fluss/topics`
- `GET /paimon/catalogs`
- `GET /users`

## 任务编排 (Scheduler Workflow)
- `GET /scheduler/workflows`
- `POST /scheduler/workflows`
- `PUT /scheduler/workflows/{id}`
- `DELETE /scheduler/workflows/{id}`
- `POST /scheduler/workflows/{id}/run`
- `GET /scheduler/workflows/logs`

## 资源中心 (Resource Center)
- `GET /variables`
- `POST /variables`
- `GET /fluss/clusters`
- `POST /fluss/clusters`
- `GET /starrocks/connections`
- `POST /starrocks/connections`
- `GET /notification/channels`
- `POST /notification/channels`
