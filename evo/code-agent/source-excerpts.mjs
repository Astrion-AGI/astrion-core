export function extractReviewExcerpts(content, objective, maxBytes = 6_500) {
  if (Buffer.byteLength(content, "utf8") <= maxBytes) return [content];
  const objectiveText = String(objective || "").toLowerCase();
  const terms = (objectiveText.match(/[a-z0-9_]+/g) || []).filter(term => term.length >= 4);
  if (/ai|opponent|difficulty|race position/.test(objectiveText)) terms.push("opponent", "difficulty", "race_position", "race");
  if (/steer|handling|turn|control/.test(objectiveText)) terms.push("steer", "physics", "collision", "oval_side");
  if (/hud|interface|mobile|touch/.test(objectiveText)) terms.push("hud", "touch", "quality", "difficulty");
  const uniqueTerms = [...new Set(terms)];
  const functionMatches = [...content.matchAll(/^(?:static\s+)?func\s+([A-Za-z0-9_]+)[^\r\n]*$/gm)];
  const candidates = [];
  const firstFunction = functionMatches[0]?.index ?? Math.min(content.length, 1_500);
  const headerEnd = content.indexOf("\n", Math.min(firstFunction, 1_500));
  const header = content.slice(0, headerEnd >= 0 ? headerEnd + 1 : Math.min(firstFunction, 1_500));
  if (header.trim()) candidates.push({ score: 100, text: header });

  const racingDeclarations = [...content.matchAll(/^(?:const|var)[^\\r\\n]*(?:AI_|OPPONENT|DIFFICULTY|RACE_POSITION|SPEED)[^\\r\\n]*(?:\\r?\\n|$)/gmi)].slice(0, 4);
  for (const declaration of racingDeclarations) candidates.push({ score: 95, text: declaration[0] });

  const blocks = functionMatches.map((match, index) => {
    const start = match.index;
    const end = functionMatches[index + 1]?.index ?? content.length;
    const block = content.slice(start, end);
    const name = match[1].toLowerCase();
    const lower = block.toLowerCase();
    let score = uniqueTerms.reduce((sum, term) => sum + (lower.includes(term) ? 2 : 0), 0);
    if (/opponent|difficulty|race_position/.test(name)) score += 8;
    if (/steer|physics|collision|oval_side/.test(name)) score += 6;
    if (/process|race/.test(name)) score += 2;
    return { score, name, block };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score);

  const selectedBlocks = blocks.length ? blocks : functionMatches.slice(0, 3).map(match => {
    const index = functionMatches.indexOf(match);
    return { score: 1, name: match[1], block: content.slice(match.index, functionMatches[index + 1]?.index ?? content.length) };
  });
  for (const item of selectedBlocks) {
    if (candidates.length >= 8) break;
    if (Buffer.byteLength(item.block, "utf8") <= maxBytes) {
      candidates.push({ score: item.score, text: item.block });
      continue;
    }
    const lines = item.block.split(/(?<=\n)/);
    const windows = [];
    for (let index = 0; index < lines.length; index++) {
      if (!uniqueTerms.some(term => lines[index].toLowerCase().includes(term))) continue;
      const from = Math.max(0, index - 1);
      const to = Math.min(lines.length, index + 2);
      const snippet = lines.slice(from, to).join("");
      if (!windows.some(window => window === snippet)) windows.push(snippet);
    }
    const signature = lines[0] || "";
    for (const snippet of [signature, ...windows]) {
      if (candidates.length >= 8) break;
      if (snippet.trim() && !candidates.some(item => item.text === snippet)) candidates.push({ score: item.score, text: snippet });
    }
  }

  const chosen = [];
  let total = 0;
  for (const item of candidates.sort((a, b) => b.score - a.score)) {
    const bytes = Buffer.byteLength(item.text, "utf8");
    if (bytes > maxBytes || total + bytes > maxBytes) continue;
    if (!chosen.includes(item.text)) {
      chosen.push(item.text);
      total += bytes;
    }
    if (chosen.length >= 8) break;
  }
  if (!chosen.length) throw new Error("E.V.O. could not extract bounded exact source excerpts for independent review.");
  return chosen;
}
