import { defineConfig } from "vitest/config";

// Executado por `npm run test:rules` dentro do Firebase Emulator Suite.
// Os três arquivos compartilham o mesmo emulador e limpam o Firestore antes de
// cada teste, por isso a execução é serial: em paralelo, um arquivo apagaria os
// documentos que o outro acabou de preparar.
export default defineConfig({
  test: {
    include: ["tests/rules/**/*.test.js", "tests/integration/**/*.test.js"],
    environment: "node",
    testTimeout: 30000,
    fileParallelism: false,
  },
});
