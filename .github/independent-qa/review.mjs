// Each actual node and rule needs a matching successful reinspection.
export function unresolved(result) {
  const remaining = result.incomplete.flatMap(([rule, nodes]) =>
    nodes.map(node => JSON.stringify([rule,node.target])));
  for (const [target,status,id] of result.follow) {
    const index = remaining.indexOf(JSON.stringify([id,target]));
    if (index < 0 || status !== "passes") return true;
    remaining.splice(index,1);
  }
  return remaining.length !== 0;
}
