import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';

export default {
  input: 'src/script_anidb_quickAdd.js',
  output: {
    file: 'dist/script_anidb_quickAdd.js',
    format: 'cjs',
  },
  plugins: [commonjs(), resolve()],
};
