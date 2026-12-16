import resolve from "@rollup/plugin-node-resolve";
import esbuild from "rollup-plugin-esbuild";
import terser from "@rollup/plugin-terser";

const dev = process.env.ROLLUP_WATCH;

export default {
  input: "src/index.ts",
  output: { file: "dist/ha-lifelike-cards.js", format: "es", sourcemap: !!dev },
  plugins: [
    resolve(),
    // Transpile only: types are checked by `tsc --noEmit`.
    esbuild({ target: "es2021", tsconfig: "tsconfig.json" }),
    !dev && terser({ format: { comments: false } }),
  ],
};
