import React from 'react';

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-stone-100 px-1 py-0.5 font-mono text-[11px] text-stone-800"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-stone-900">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function MessageContent({ content }: { content: string }) {
  const blocks = content.split(/(```[\s\S]*?```)/g).filter(Boolean);

  return (
    <div className="space-y-1.5 text-xs leading-relaxed">
      {blocks.map((block, idx) => {
        if (block.startsWith('```') && block.endsWith('```')) {
          const lines = block.slice(3, -3).split('\n');
          const firstLine = lines[0]?.trim() ?? '';
          const hasLang = firstLine.length > 0 && !firstLine.includes(' ');
          const code = (hasLang ? lines.slice(1) : lines).join('\n').trim();
          return (
            <pre
              key={idx}
              className="overflow-x-auto rounded-lg bg-stone-900 p-2.5 font-mono text-[11px] text-stone-100"
            >
              <code>{code}</code>
            </pre>
          );
        }

        const lines = block.split('\n');
        return (
          <div key={idx} className="space-y-1">
            {lines.map((line, lineIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return null;
              if (trimmed.startsWith('### ')) {
                return (
                  <p key={lineIdx} className="font-semibold text-stone-900">
                    {renderInline(trimmed.slice(4))}
                  </p>
                );
              }
              if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
                return (
                  <p key={lineIdx} className="text-[13px] font-semibold text-stone-900">
                    {renderInline(trimmed.replace(/^#+\s+/, ''))}
                  </p>
                );
              }
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={lineIdx} className="flex items-start gap-1.5 pl-1">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-stone-400" />
                    <span>{renderInline(trimmed.replace(/^[-*]\s+/, ''))}</span>
                  </div>
                );
              }
              if (/^\d+\.\s+/.test(trimmed)) {
                const numMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
                if (numMatch) {
                  return (
                    <div key={lineIdx} className="flex items-start gap-1.5 pl-1">
                      <span className="font-medium text-stone-500">{numMatch[1]}</span>
                      <span>{renderInline(numMatch[2])}</span>
                    </div>
                  );
                }
              }
              return <p key={lineIdx}>{renderInline(trimmed)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}
