#!/usr/bin/env bash
# Regenerates src/taskify/_generated/models.py from contract/openapi.yaml.
# CI runs this and fails when it changes a file (M15-01). Never edit the output.
set -euo pipefail
cd "$(dirname "$0")/.."
datamodel-codegen \
  --input ../../contract/openapi.yaml --input-file-type openapi \
  --output-model-type pydantic_v2.BaseModel \
  --target-python-version 3.10 \
  --disable-timestamp --use-standard-collections --use-union-operator \
  --field-constraints --strict-nullable --collapse-root-models \
  --output src/taskify/_generated/models.py 2>/dev/null
