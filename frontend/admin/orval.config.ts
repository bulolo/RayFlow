import { defineConfig } from 'orval';

export default defineConfig({
  rayflowAdmin: {
    input: process.env.RAYFLOW_SDK_SPEC ?? './openapi.json',
    output: {
      mode: 'tags',
      target: process.env.RAYFLOW_SDK_OUTPUT ?? './src/lib/sdk/sdk.ts',
      client: 'react-query',
      clean: !process.env.RAYFLOW_SDK_OUTPUT,
      urlEncodeParameters: true,
      override: {
        mutator: {
          path: './src/shared/api/client.ts',
          name: 'customFetch',
        },
        fetch: {
          includeHttpResponseReturnType: false,
        },
      },
    },
  },
});
