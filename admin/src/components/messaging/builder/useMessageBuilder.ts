import { useCallback, useEffect, useRef, useState } from "react";
import { createBlock, parseHtmlToBlocks } from "./parseHtml";
import { serializeBlocks } from "./serialize";
import type { BuilderBlock, BuilderBlockType, BuilderLang, KeyboardButton } from "./types";

const KEYBOARD_STORAGE_KEY = "bc-builder-keyboard";

function loadKeyboard(): KeyboardButton[][] {
  try {
    const raw = sessionStorage.getItem(KEYBOARD_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as KeyboardButton[][];
  } catch {
    return [];
  }
}

function saveKeyboard(rows: KeyboardButton[][]) {
  try {
    sessionStorage.setItem(KEYBOARD_STORAGE_KEY, JSON.stringify(rows));
  } catch {
    /* ignore */
  }
}

export function useMessageBuilder(
  textAm: string,
  textEn: string,
  onTextAmChange: (v: string) => void,
  onTextEnChange: (v: string) => void,
  lang: BuilderLang
) {
  const [blocksAm, setBlocksAm] = useState<BuilderBlock[]>(() => parseHtmlToBlocks(textAm));
  const [blocksEn, setBlocksEn] = useState<BuilderBlock[]>(() => parseHtmlToBlocks(textEn));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [keyboardRows, setKeyboardRows] = useState<KeyboardButton[][]>(loadKeyboard);
  const syncingRef = useRef(false);
  const lastExternalAm = useRef(textAm);
  const lastExternalEn = useRef(textEn);

  const blocks = lang === "am" ? blocksAm : blocksEn;
  const setBlocks = lang === "am" ? setBlocksAm : setBlocksEn;

  const syncToText = useCallback(
    (nextBlocks: BuilderBlock[], targetLang: BuilderLang) => {
      const html = serializeBlocks(nextBlocks);
      const last = targetLang === "am" ? lastExternalAm.current : lastExternalEn.current;
      if (html === last) return;

      // Keep syncing flag until the matching external prop lands (avoids re-parse race).
      syncingRef.current = true;
      if (targetLang === "am") {
        lastExternalAm.current = html;
        onTextAmChange(html);
      } else {
        lastExternalEn.current = html;
        onTextEnChange(html);
      }
    },
    [onTextAmChange, onTextEnChange]
  );

  useEffect(() => {
    if (textAm === lastExternalAm.current) {
      syncingRef.current = false;
      return;
    }
    if (syncingRef.current && textAm !== lastExternalAm.current) {
      // Parent text changed while we were syncing outbound — accept external.
      syncingRef.current = false;
    }
    lastExternalAm.current = textAm;
    setBlocksAm(parseHtmlToBlocks(textAm));
  }, [textAm]);

  useEffect(() => {
    if (textEn === lastExternalEn.current) {
      syncingRef.current = false;
      return;
    }
    if (syncingRef.current && textEn !== lastExternalEn.current) {
      syncingRef.current = false;
    }
    lastExternalEn.current = textEn;
    setBlocksEn(parseHtmlToBlocks(textEn));
  }, [textEn]);

  useEffect(() => {
    saveKeyboard(keyboardRows);
  }, [keyboardRows]);

  const updateBlocks = useCallback(
    (updater: (prev: BuilderBlock[]) => BuilderBlock[]) => {
      setBlocks((prev) => {
        const next = updater(prev);
        syncToText(next, lang);
        return next;
      });
    },
    [lang, setBlocks, syncToText]
  );

  const addBlock = useCallback(
    (type: BuilderBlockType, index?: number) => {
      const block = createBlock(type);
      updateBlocks((prev) => {
        if (index === undefined || index >= prev.length) return [...prev, block];
        const next = [...prev];
        next.splice(index, 0, block);
        return next;
      });
      setSelectedId(block.id);
    },
    [updateBlocks]
  );

  const updateBlock = useCallback(
    (id: string, props: Record<string, string | number | boolean>) => {
      updateBlocks((prev) => prev.map((b) => (b.id === id ? { ...b, props } : b)));
    },
    [updateBlocks]
  );

  const deleteBlock = useCallback(
    (id: string) => {
      updateBlocks((prev) => prev.filter((b) => b.id !== id));
      setSelectedId((cur) => (cur === id ? null : cur));
    },
    [updateBlocks]
  );

  const reorderBlocks = useCallback(
    (from: number, to: number) => {
      if (from === to) return;
      updateBlocks((prev) => {
        const next = [...prev];
        const [item] = next.splice(from, 1);
        next.splice(to, 0, item);
        return next;
      });
    },
    [updateBlocks]
  );

  const selectedBlock = blocks.find((b) => b.id === selectedId) ?? null;

  const insertEmojiToSelected = useCallback(
    (emoji: string) => {
      if (!selectedBlock) return;
      const key = selectedBlock.type === "emoji_block" ? "emojis" : "text";
      const current = String(selectedBlock.props[key] ?? "");
      updateBlock(selectedBlock.id, { ...selectedBlock.props, [key]: current + emoji });
    },
    [selectedBlock, updateBlock]
  );

  return {
    blocks,
    selectedId,
    selectedBlock,
    keyboardRows,
    setSelectedId,
    setKeyboardRows,
    addBlock,
    updateBlock,
    deleteBlock,
    reorderBlocks,
    insertEmojiToSelected,
  };
}
