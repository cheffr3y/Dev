"use client";

import { useState } from "react";
import { Button, Card } from "@/components/ui";
import { CHATGPT_RULES, INGREDIENT_FILE, ingredientListForChatGPT } from "@/lib/recipes/import-chatgpt";

// One-time setup that makes ChatGPT use this catalog's names and units, so more lines match by themselves.
export function ChatGptSetup({ items, recipes }: { items: { name: string; category: string; unit: string }[]; recipes: { name: string; yieldUnit: string }[] }) {
  const [copied, setCopied] = useState("");
  function download() {
    const file = new Blob([ingredientListForChatGPT(items, recipes, new Date().toLocaleDateString("en-US", { dateStyle: "long" }))], { type: "text/markdown" });
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: INGREDIENT_FILE });
    link.click(); URL.revokeObjectURL(link.href);
  }
  return <Card className="p-4"><details><summary className="cursor-pointer text-sm font-medium text-ink">Set up ChatGPT for better matches</summary>
    <ol className="mt-3 list-decimal space-y-4 pl-5 text-sm text-ink">
      <li><p>Download your ingredient names and add the file to ChatGPT&apos;s reference files. It has names and units only, no prices. Replace it when you&apos;ve added a lot of ingredients.</p>
        <Button type="button" variant="secondary" className="mt-2" onClick={download}>Download {INGREDIENT_FILE}</Button></li>
      <li><p>Add these rules to the end of ChatGPT&apos;s instructions.</p>
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border border-hairline bg-stone p-3 font-sans text-xs">{CHATGPT_RULES}</pre>
        <div className="mt-2 flex items-center gap-3"><Button type="button" variant="secondary" onClick={async () => { try { await navigator.clipboard.writeText(CHATGPT_RULES); setCopied("Copied"); } catch { setCopied("Couldn't copy. Select the text above instead."); } }}>Copy the rules</Button><span role="status" className="text-xs text-zinc-500">{copied}</span></div></li>
    </ol>
  </details></Card>;
}
