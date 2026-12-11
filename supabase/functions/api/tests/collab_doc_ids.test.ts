// Todo campo de texto colaborativo (src/utils/docFields.ts) precisa ter o prefixo do id aceito pelo CHECK de
// collab_doc_updates.doc_id. Já deixou o texto da documentação sem abrir ("doc" faltava na lista).
import { assert } from "@std/assert";
import { DOC_FIELDS } from "../../../../src/utils/docFields.ts";

Deno.test("[colab] o CHECK de doc_id aceita o id de todos os campos colaborativos", async () => {
  const dir = new URL("../../../migrations/", import.meta.url);
  const files: string[] = [];
  for await (const f of Deno.readDir(dir)) if (f.name.endsWith(".sql")) files.push(f.name);
  files.sort();
  let regex: string | undefined;
  for (const name of files) {
    const sql = await Deno.readTextFile(new URL(name, dir));
    for (const m of sql.matchAll(/doc_id\s*~\s*'([^']+)'/g)) regex = m[1]; // a última migração vence
  }
  assert(regex, "nenhum CHECK de doc_id encontrado nas migrações");
  const re = new RegExp(regex);
  for (const [kind, f] of Object.entries(DOC_FIELDS)) {
    const id = `${f.prefix}_00000000-0000-4000-8000-000000000001_${f.field}`;
    assert(re.test(id), `${kind}: o id ${id} é recusado pelo CHECK de collab_doc_updates`);
  }
});
