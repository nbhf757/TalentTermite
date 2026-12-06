import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Short commit id of the build, sent with each feedback note so the triage run knows which version the rep had.
const build = (process.env.COMMIT_REF ?? process.env.CF_PAGES_COMMIT_SHA ?? 'dev').slice(0, 7)

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: { __APP_BUILD__: JSON.stringify(build) },
})
