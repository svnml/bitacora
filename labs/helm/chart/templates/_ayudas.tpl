{{/* Lo que identifica a los pods. No puede cambiar entre versiones. */}}
{{- define "libreria.selector" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/* Las etiquetas de todos los objetos. */}}
{{- define "libreria.etiquetas" -}}
{{ include "libreria.selector" . }}
app.kubernetes.io/version: {{ .Values.imagen.etiqueta | default .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end }}

{{- define "libreria.imagen" -}}
{{ .Values.imagen.repositorio }}:{{ .Values.imagen.etiqueta | default .Chart.AppVersion }}
{{- end }}

{{- define "libreria.seguridad" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: [ALL]
{{- end }}
