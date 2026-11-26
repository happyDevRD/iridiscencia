import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, FileText, Film, Share2, X } from "lucide-react";
import LoginScreen from "../seleccion/LoginScreen";
import {
  ApiError,
  accessWithKey,
  baseName,
  fileUrl,
  formatBytes,
  getDelivery,
  imageUrl,
  keyFromPath,
  login,
  logout as apiLogout,
  usernameFromPath,
  zipUrl,
  type Delivery,
  type DeliveryFile,
} from "./api";

/**
 * Portal privado donde el cliente ve y descarga sus fotos terminadas (entrega digital).
 * - Enlace directo del WhatsApp: iridiscencia.com/entrega/e_<id>_<firma> → entra sin contraseña.
 * - Respaldo: iridiscencia.com/entrega/<usuario> + la contraseña de 6 dígitos (la misma de la selección).
 * La sesión va en una cookie HttpOnly y la llave sale de la barra de direcciones al entrar.
 * Los archivos se descargan en su calidad original, uno a uno o todos en un ZIP.
 */

const EXPIRED = "Tu sesión terminó. Vuelve a entrar con el enlace del WhatsApp o con tu contraseña.";

type Phase = "checking" | "login" | "gallery";

function showPath(path: string) {
  if (window.location.pathname !== path) window.history.replaceState(null, "", path);
}

const longDate = (iso: string) => new Date(iso).toLocaleDateString("es-DO", { day: "numeric", month: "long" });

export default function EntregaApp() {
  const [phase, setPhase] = useState<Phase>("checking");
  const [username, setUsername] = useState(() => usernameFromPath());
  const [notice, setNotice] = useState("");
  const [galleryKey, setGalleryKey] = useState(0);

  useEffect(() => {
    document.title = "Tus fotos · Iridiscencia";
  }, []);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const key = keyFromPath();
    const start = async () => {
      if (key) {
        showPath("/entrega");
        try {
          const { username: user } = await accessWithKey(key);
          setUsername(user);
          showPath(`/entrega/${encodeURIComponent(user)}`);
          setPhase("gallery");
        } catch (e) {
          setNotice(e instanceof Error ? e.message : "No se pudo abrir el enlace.");
          setPhase("login");
        }
        return;
      }
      try {
        await getDelivery();
        setPhase("gallery");
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 401)) setNotice(e instanceof Error ? e.message : "");
        setPhase("login");
      }
    };
    void start();
  }, []);

  const signOut = useCallback((message = "") => {
    void apiLogout();
    setPhase("login");
    setNotice(message);
  }, []);

  if (phase === "checking") {
    return (
      <Shell>
        <p className="px-5 pt-24 text-center text-muted-foreground" role="status">
          Abriendo tus fotos…
        </p>
      </Shell>
    );
  }

  if (phase === "login") {
    return (
      <Shell>
        <LoginScreen
          initialUsername={username}
          notice={notice}
          title="Tus fotos"
          intro="Toca el botón «Ver y descargar mis fotos» del WhatsApp que te enviamos y entrarás directo. Si no lo tienes a mano, entra con tu usuario y la contraseña de 6 dígitos (la misma que usaste para elegir tus fotos)."
          login={login}
          onLogin={(user) => {
            setUsername(user);
            setNotice("");
            showPath(`/entrega/${encodeURIComponent(user)}`);
            setGalleryKey((k) => k + 1);
            setPhase("gallery");
          }}
        />
      </Shell>
    );
  }

  return <Gallery key={galleryKey} onExpired={() => signOut(EXPIRED)} onLogout={() => signOut()} />;
}

function Gallery({ onExpired, onLogout }: { onExpired: () => void; onLogout: () => void }) {
  const [data, setData] = useState<Delivery | null>(null);
  const [loadError, setLoadError] = useState("");
  const [viewer, setViewer] = useState<number | null>(null);

  useEffect(() => {
    getDelivery()
      .then(setData)
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) onExpired();
        else setLoadError(e instanceof Error ? e.message : "No se pudieron abrir tus fotos.");
      });
  }, [onExpired]);

  const images = useMemo(() => (data ? data.files.filter((f) => f.kind === "IMAGE") : []), [data]);
  const others = useMemo(() => (data ? data.files.filter((f) => f.kind !== "IMAGE") : []), [data]);

  if (loadError) {
    return (
      <Shell onLogout={onLogout}>
        <div className="mx-auto max-w-md px-5 py-24 text-center">
          <h1 className="font-display text-4xl">No pudimos abrir tus fotos</h1>
          <p className="mt-4 text-muted-foreground">{loadError}</p>
          <a
            href="https://iridiscencia.com/whatsapp"
            className="mt-8 inline-flex h-11 items-center rounded-full border border-border px-6"
          >
            Escribir al estudio
          </a>
        </div>
      </Shell>
    );
  }
  if (!data) {
    return (
      <Shell onLogout={onLogout}>
        <p className="py-24 text-center text-muted-foreground" role="status">
          Cargando tus fotos…
        </p>
      </Shell>
    );
  }

  const count = data.files.length;

  return (
    <Shell studio={data.studio} onLogout={onLogout}>
      <header className="mx-auto max-w-6xl px-5 pb-6 pt-10 sm:px-8">
        <p className="text-muted-foreground">
          {data.customerFirstName ? `Hola, ${data.customerFirstName}.` : "Hola."} {data.title}
        </p>
        <h1 className="mt-2 font-display text-5xl leading-none sm:text-6xl">Tus fotos</h1>
        <p className="mt-4 max-w-xl leading-relaxed text-muted-foreground">
          {count === 1 ? "Tu archivo está listo" : `Tus ${count} archivos están listos`} en alta calidad (
          {formatBytes(data.totalBytes)}). Están disponibles hasta el{" "}
          <strong className="text-foreground">{longDate(data.expiresAt)}</strong>: descárgalos y guárdalos en tu teléfono o
          computadora.
        </p>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground">
          En el celular, abre una foto y toca «Guardar» para que quede en tu galería. En la computadora es más cómodo
          «Descargar todo».
        </p>
      </header>

      <main className="mx-auto max-w-6xl px-3 pb-40 sm:px-8">
        {count === 0 ? (
          <p className="py-16 text-center text-muted-foreground">Todavía no hay archivos en tu entrega.</p>
        ) : (
          <>
            {images.length > 0 && (
              <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" aria-label="Fotos">
                {images.map((f, i) => (
                  <li key={f.name}>
                    <button
                      type="button"
                      onClick={() => setViewer(i)}
                      aria-label={`Ver ${baseName(f.name)}`}
                      className="group block w-full overflow-hidden rounded-[6px] bg-card outline-offset-2"
                    >
                      <img
                        src={imageUrl(f.name, "thumb")}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="aspect-[4/5] w-full object-cover transition-opacity group-hover:opacity-90"
                      />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {others.length > 0 && (
              <section className="mt-10" aria-labelledby="otros">
                <h2 id="otros" className="px-2 font-display text-2xl sm:px-0">
                  {others.every((f) => f.kind === "VIDEO") ? "Videos" : "Otros archivos"}
                </h2>
                <ul className="mt-3 divide-y divide-border rounded-[8px] border border-border">
                  {others.map((f) => (
                    <OtherFile key={f.name} file={f} />
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </main>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4 sm:px-8">
            <p className="text-sm text-muted-foreground">
              {count} archivo{count === 1 ? "" : "s"} · {formatBytes(data.totalBytes)} · hasta el {longDate(data.expiresAt)}
            </p>
            <a
              href={zipUrl()}
              download={data.zipName}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-foreground px-6 font-medium text-background max-sm:w-full"
            >
              <Download size={18} />
              Descargar todo ({formatBytes(data.totalBytes)})
            </a>
          </div>
        </div>
      )}

      {viewer !== null && images.length > 0 && (
        <Viewer files={images} index={viewer} onChange={setViewer} onClose={() => setViewer(null)} />
      )}
    </Shell>
  );
}

function OtherFile({ file }: { file: DeliveryFile }) {
  const Icon = file.kind === "VIDEO" ? Film : FileText;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <Icon size={20} className="shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{baseName(file.name)}</p>
        <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
      </div>
      <a
        href={fileUrl(file.name)}
        download={baseName(file.name)}
        aria-label={`Descargar ${baseName(file.name)}`}
        className="flex h-11 items-center gap-1.5 rounded-full border border-border px-4 text-sm"
      >
        <Download size={16} />
        Descargar
      </a>
    </li>
  );
}

/** ¿Este navegador puede pasar un archivo al menú de compartir (y de ahí «Guardar imagen»)? */
function canShareFiles(): boolean {
  try {
    return (
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [new File([""], "foto.jpg", { type: "image/jpeg" })] })
    );
  } catch {
    return false;
  }
}

function Viewer({
  files,
  index,
  onChange,
  onClose,
}: {
  files: DeliveryFile[];
  index: number;
  onChange: (i: number) => void;
  onClose: () => void;
}) {
  const file = files[index];
  const name = baseName(file.name);
  const touchX = useRef<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState("");
  const shareable = useMemo(canShareFiles, []);
  const prev = useCallback(() => onChange((index - 1 + files.length) % files.length), [index, files.length, onChange]);
  const next = useCallback(() => onChange((index + 1) % files.length), [index, files.length, onChange]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      before?.focus();
    };
  }, []);

  useEffect(() => {
    setShareError("");
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, onClose]);

  /** Baja el original y abre el menú del teléfono («Guardar imagen», enviarla…). */
  const share = async () => {
    setSharing(true);
    setShareError("");
    try {
      const res = await fetch(fileUrl(file.name));
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      await navigator.share({ files: [new File([blob], name, { type: blob.type || "image/jpeg" })] });
    } catch (e) {
      // Cerrar el menú sin elegir nada no es un error.
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setShareError("No se pudo abrir el menú del teléfono. Usa «Descargar».");
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Foto en grande"
      className="fixed inset-0 z-30 flex flex-col bg-tinta text-blanco"
      onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        if (Math.abs(dx) > 50) (dx < 0 ? next : prev)();
        touchX.current = null;
      }}
    >
      <div className="flex h-14 shrink-0 items-center justify-between px-4 text-sm text-blanco/70">
        <span className="tabular-nums">
          {index + 1} / {files.length}
        </span>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Cerrar" className="-mr-2 p-2 text-blanco">
          <X size={24} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2">
        <img key={file.name} src={imageUrl(file.name, "view")} alt="" className="max-h-full max-w-full object-contain" />
        <button type="button" onClick={prev} aria-label="Anterior" className="absolute left-1 hidden p-3 sm:block">
          <ChevronLeft size={32} />
        </button>
        <button type="button" onClick={next} aria-label="Siguiente" className="absolute right-1 hidden p-3 sm:block">
          <ChevronRight size={32} />
        </button>
      </div>
      <div className="flex shrink-0 flex-col items-center gap-2 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="min-h-5 text-center text-sm text-blanco/75" aria-live="polite">
          {shareError || `${name} · ${formatBytes(file.size)}`}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {shareable && (
            <button
              type="button"
              onClick={() => void share()}
              disabled={sharing}
              className="flex h-12 items-center gap-2 rounded-full bg-blanco px-6 font-medium text-tinta disabled:opacity-60"
            >
              <Share2 size={18} />
              {sharing ? "Preparando…" : "Guardar"}
            </button>
          )}
          <a
            href={fileUrl(file.name)}
            download={name}
            className={`flex h-12 items-center gap-2 rounded-full px-6 font-medium ${
              shareable ? "border border-blanco/40 text-blanco" : "bg-blanco text-tinta"
            }`}
          >
            <Download size={18} />
            Descargar
          </a>
        </div>
      </div>
    </div>
  );
}

function Shell({ studio, onLogout, children }: { studio?: string; onLogout?: () => void; children: React.ReactNode }) {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <div className="border-b border-border">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5 sm:px-8">
          <a href="/" className="font-display text-xl">
            {studio ?? "Iridiscencia"}
          </a>
          {onLogout && (
            <button type="button" onClick={onLogout} className="-mr-3 h-10 px-3 text-sm text-muted-foreground hover:text-foreground">
              Salir
            </button>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
