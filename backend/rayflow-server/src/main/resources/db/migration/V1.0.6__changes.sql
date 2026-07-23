UPDATE rf_platform_settings
SET buildkit_image = 'ccr.ccs.tencentyun.com/rayflow/buildkit:buildx-stable-1'
WHERE buildkit_image IN (
  '192.168.103.162:8088/rayflow/buildkit:buildx-stable-1',
  'moby/buildkit:buildx-stable-1'
);
