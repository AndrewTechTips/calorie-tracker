// The "show more" under a long list. The words in it are collapsibleList.ts's.
import { useEffect } from "react";
import { wireCollapsibleListToggle } from "./collapsibleList";
import { UnfoldBoldIcon } from "./icons";

export function CollapseToggle({ id, listId }: { id: string; listId: string }) {
  useEffect(() => wireCollapsibleListToggle(listId, id), [listId, id]);
  return (
    <button type="button" className="list-collapse-toggle" id={id} hidden aria-expanded="false">
      <span className="list-collapse-toggle-label" />
      <UnfoldBoldIcon className="list-collapse-chevron" />
    </button>
  );
}
