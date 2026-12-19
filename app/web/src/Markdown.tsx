import DOMPurify from "dompurify";
import { marked, type MarkedOptions } from "marked";

// El texto puede venir de una issue, un acta o una transcripción de otra persona: sin guiones, estilos ni formularios.
export const aHtml = (texto: string, opciones?: MarkedOptions) =>
  DOMPurify.sanitize(marked.parse(texto, opciones) as string, { FORBID_TAGS: ["style", "form", "button", "textarea", "select"], FORBID_ATTR: ["style"] });

export default function Markdown({ texto }: { texto: string }) {
  return <div className="md" dangerouslySetInnerHTML={{ __html: aHtml(texto, { breaks: true }) }} />;
}
