import { GraduationCap, ListChecks } from "lucide-react";
import { Modal } from "../ui";

/** Primera vez que se abre la app: qué es Atalaya y cómo empezar (tutorial o primeros pasos). */
export default function Bienvenida({ onClose }: { onClose: (destino?: string) => void }) {
  return (
    <Modal titulo="Te damos la bienvenida a Atalaya" onClose={() => onClose()}>
      <p className="text-2">Atalaya es tu copiloto para gestionar proyectos con Claude. En dos frases:</p>
      <ul className="text-2" style={{ lineHeight: 1.7 }}>
        <li><b>Hablas con la IA en Claude Desktop</b>, la app que ya tienes. Atalaya le da tus herramientas: tu cartera de proyectos, tu sistema de gestión (Jira u otro), SharePoint…</li>
        <li><b>Esta app es tu panel</b>: organizas la cartera en grupos y proyectos, conectas los plugins y ves todo lo que ha hecho la IA.</li>
      </ul>
      <p className="text-2">Todo se queda en tu equipo, en tu carpeta de Atalaya. Nada se escribe en tu sistema de gestión ni en SharePoint sin que lo confirmes.</p>
      <div className="sep" />
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button className="btn" onClick={() => onClose("inicio")}><ListChecks size={16} /> Ir a primeros pasos</button>
        <button className="btn primary" onClick={() => onClose("ayuda/tutorial/como-funciona")}><GraduationCap size={16} /> Hacer el tutorial</button>
      </div>
    </Modal>
  );
}
