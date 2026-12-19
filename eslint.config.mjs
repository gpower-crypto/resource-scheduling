import tseslint from 'typescript-eslint';
export default [
 {ignores:['dist/**','dist-web/**','test-results/**','node_modules/**']},
 {files:['**/*.{ts,tsx}'],languageOptions:{parser:tseslint.parser,parserOptions:{ecmaFeatures:{jsx:true},sourceType:'module'}}},
 {files:['**/*.{mjs,js,ts,tsx}'],rules:{'no-debugger':'error','no-unreachable':'error','no-dupe-keys':'error','no-duplicate-case':'error','no-constant-binary-expression':'error','eqeqeq':['error','always',{null:'ignore'}]}}
];
