// Usado só para gerar a versão de página única (prévia) — não faz parte do app Next.
import { createRoot } from "react-dom/client";
import FilterLab from "../components/FilterLab";
createRoot(document.getElementById("root")!).render(<FilterLab />);
