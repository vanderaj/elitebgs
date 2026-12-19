<!--
  Copyright 2026 Elite BGS contributors and Sayak Mukhopadhyay

  Licensed under the Apache License, Version 2.0 (the "License");
  you may not use this file except in compliance with the License.
  You may obtain a copy of the License at

  http://www.apache.org/licenses/LICENSE-2.0

  Unless required by applicable law or agreed to in writing, software
  distributed under the License is distributed on an "AS IS" BASIS,
  WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
  See the License for the specific language governing permissions and
  limitations under the License.
-->

<template>
  <swagger-ui :specs="specs" :version="version"></swagger-ui>
</template>

<script>
import SwaggerUi from '@/components/swagger/SwaggerUi'

export default {
  name: 'EddbApiDocs',
  components: {
    'swagger-ui': SwaggerUi
  },
  props: {
    version: {
      type: String,
      default: ''
    }
  },
  data() {
    return {
      specs: [
        // {
        //   versionName: 'V1',
        //   specLocation: 'https://eddbapi.elitebgs.app/api/v1/api-docs.json',
        //   swaggerLocation: 'https://eddbapi.elitebgs.app/api/v1/docs'
        // },
        // {
        //   versionName: 'V2',
        //   specLocation: 'https://eddbapi.elitebgs.app/api/v2/api-docs.json',
        //   swaggerLocation: 'https://eddbapi.elitebgs.app/api/v2/docs'
        // },
        // {
        //   versionName: 'V3',
        //   specLocation: 'https://eddbapi.elitebgs.app/api/v3/api-docs.json',
        //   swaggerLocation: 'https://eddbapi.elitebgs.app/api/v3/docs'
        // },
        {
          versionName: 'V4',
          specLocation: 'https://eddbapi.elitebgs.app/api/v4/api-docs.json',
          swaggerLocation: 'https://eddbapi.elitebgs.app/api/v4/docs'
        }
      ]
    }
  }
}
</script>

<style scoped></style>
