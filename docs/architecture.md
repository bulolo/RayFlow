# RayFlow Architecture

RayFlow uses a three-layer structure:

- `backend`: Spring Boot API service and integration modules.
- `frontend/admin`: Next.js 16 management console (App Router).
- `frontend/website`: Next.js website.
- `frontend/docs`: VitePress documentation site.

Core domains are grouped by Flink jobs and clusters, Fluss topics, Paimon catalogs, tenants, and users. The current implementation provides CRUD and integration extension points; production-grade authentication, submission execution, and SDK-specific clients should be hardened next.
