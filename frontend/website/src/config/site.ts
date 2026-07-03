const defaultAdminUrl = 'http://localhost:8080';
const defaultDocsUrl = 'http://localhost:8003';
const defaultRepositoryUrl = 'https://github.com/bulolo/RayFlow';

export const siteConfig = {
  adminBaseUrl: process.env.NEXT_PUBLIC_ADMIN_BASE_URL || defaultAdminUrl,
  docsUrl: process.env.NEXT_PUBLIC_DOCS_URL || defaultDocsUrl,
  repositoryUrl: process.env.NEXT_PUBLIC_REPOSITORY_URL || defaultRepositoryUrl,
};
