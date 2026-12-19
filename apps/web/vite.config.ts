import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
export default defineConfig({resolve:{alias:process.env.VITE_PERF_COMPARE==='1'?[{find:/^react-dom\/client$/,replacement:'react-dom/profiling'}]:[]},root:fileURLToPath(new URL('.',import.meta.url)),build:{outDir:fileURLToPath(new URL('../../dist-web',import.meta.url)),emptyOutDir:true},esbuild:{jsx:'automatic'}});
