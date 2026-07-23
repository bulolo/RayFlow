{{- define "rayflow.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "rayflow.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "rayflow.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "rayflow.selectorLabels" -}}
app.kubernetes.io/name: {{ include "rayflow.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "rayflow.componentLabels" -}}
{{ include "rayflow.labels" .root }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "rayflow.componentSelectorLabels" -}}
{{ include "rayflow.selectorLabels" .root }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "rayflow.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "rayflow.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.image" -}}
{{- $registry := .registry -}}
{{- $repository := .repository -}}
{{- $tag := .tag -}}
{{- if $registry -}}
{{- printf "%s/%s:%s" ($registry | trimSuffix "/") $repository $tag -}}
{{- else -}}
{{- printf "%s:%s" $repository $tag -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.appImage" -}}
{{- $root := .root -}}
{{- $image := .image -}}
{{- $tag := default $root.Values.global.imageTag $image.tag -}}
{{- $pullPolicy := default $root.Values.global.imagePullPolicy $image.pullPolicy -}}
image: {{ include "rayflow.image" (dict "registry" $root.Values.global.imageRegistry "repository" $image.repository "tag" $tag) }}
imagePullPolicy: {{ $pullPolicy }}
{{- end -}}

{{- define "rayflow.externalImage" -}}
{{- $image := .image -}}
{{- $tag := required "image tag is required" $image.tag -}}
{{- $pullPolicy := default "IfNotPresent" $image.pullPolicy -}}
image: {{ include "rayflow.image" (dict "registry" $image.registry "repository" $image.repository "tag" $tag) }}
imagePullPolicy: {{ $pullPolicy }}
{{- end -}}

{{- define "rayflow.secretName" -}}
{{- if .Values.secrets.existingSecret -}}
{{- .Values.secrets.existingSecret -}}
{{- else -}}
{{- printf "%s-secret" (include "rayflow.fullname" .) -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.postgresqlSecretName" -}}
{{- if .Values.postgresql.auth.existingSecret -}}
{{- .Values.postgresql.auth.existingSecret -}}
{{- else -}}
{{- include "rayflow.secretName" . -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.rustfsSecretName" -}}
{{- if .Values.rustfs.auth.existingSecret -}}
{{- .Values.rustfs.auth.existingSecret -}}
{{- else -}}
{{- include "rayflow.secretName" . -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.redisSecretName" -}}
{{- if .Values.redis.auth.existingSecret -}}
{{- .Values.redis.auth.existingSecret -}}
{{- else -}}
{{- include "rayflow.secretName" . -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.backendUrl" -}}
{{- printf "http://%s-backend:%v" (include "rayflow.fullname" .) .Values.backend.service.port -}}
{{- end -}}

{{- define "rayflow.workerUrl" -}}
{{- printf "http://%s-worker:%v" (include "rayflow.fullname" .) .Values.worker.service.port -}}
{{- end -}}

{{- define "rayflow.postgresHost" -}}
{{- if .Values.postgresql.enabled -}}
{{- printf "%s-postgresql" (include "rayflow.fullname" .) -}}
{{- else -}}
{{- required "backend.env.RAYFLOW_DB_HOST is required when postgresql.enabled=false" .Values.backend.env.RAYFLOW_DB_HOST -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.redisHost" -}}
{{- if .Values.redis.enabled -}}
{{- printf "%s-redis" (include "rayflow.fullname" .) -}}
{{- else -}}
{{- required "backend.env.RAYFLOW_REDIS_HOST is required when redis.enabled=false" .Values.backend.env.RAYFLOW_REDIS_HOST -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.rustfsEndpoint" -}}
{{- if .Values.rustfs.enabled -}}
{{- printf "http://%s-rustfs:%v" (include "rayflow.fullname" .) .Values.rustfs.service.apiPort -}}
{{- else -}}
{{- required "backend.env.RAYFLOW_ARTIFACT_S3_ENDPOINT is required when rustfs.enabled=false" .Values.backend.env.RAYFLOW_ARTIFACT_S3_ENDPOINT -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.rustfsServiceEndpoint" -}}
{{- printf "http://%s-rustfs.%s.svc.cluster.local:%v" (include "rayflow.fullname" .) .Release.Namespace .Values.rustfs.service.apiPort -}}
{{- end -}}

{{- define "rayflow.rustfsK8sEndpoint" -}}
{{- if .Values.backend.env.RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT -}}
{{- .Values.backend.env.RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT -}}
{{- else if .Values.artifact.s3.k8sEndpoint -}}
{{- .Values.artifact.s3.k8sEndpoint -}}
{{- else if .Values.rustfs.enabled -}}
{{- include "rayflow.rustfsServiceEndpoint" . -}}
{{- else -}}
{{- include "rayflow.rustfsEndpoint" . -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.flinkRestUrl" -}}
{{- if .Values.flink.enabled -}}
{{- printf "http://%s-flink:%v" (include "rayflow.fullname" .) .Values.flink.service.restPort -}}
{{- else -}}
{{- required "backend.env.RAYFLOW_BUILTIN_FLINK_REST_URL is required when flink.enabled=false" .Values.backend.env.RAYFLOW_BUILTIN_FLINK_REST_URL -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.flinkSqlGatewayUrl" -}}
{{- if .Values.flink.enabled -}}
{{- printf "http://%s-flink:%v" (include "rayflow.fullname" .) .Values.flink.service.sqlGatewayPort -}}
{{- else -}}
{{- required "backend.env.RAYFLOW_BUILTIN_FLINK_SQL_GATEWAY_URL is required when flink.enabled=false" .Values.backend.env.RAYFLOW_BUILTIN_FLINK_SQL_GATEWAY_URL -}}
{{- end -}}
{{- end -}}

{{- define "rayflow.storageClass" -}}
{{- if .Values.global.storageClass }}
storageClassName: {{ .Values.global.storageClass | quote }}
{{- end -}}
{{- end -}}
