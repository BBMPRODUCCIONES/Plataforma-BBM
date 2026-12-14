import { useState, useMemo, useRef, useCallback, useEffect } from "react";
import { ContactoCliente } from "@/components/ContactoCliente";
import { puedeVerificarCostos } from "@/lib/permisosCostos";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PersonalNominaSelect } from "@/components/PersonalNominaSelect";
import { logger } from "@/lib/logger";
import { cn } from "@/lib/utils";
import Layout from "@/components/Layout";
import { PanelHeader } from "@/components/PanelHeader";
import { MatrixTable } from "@/components/MatrixTable";
import { StatusSelect } from "@/components/StatusSelect";
import { EventCalendar } from "@/components/EventCalendar";
import { DashboardStats } from "@/components/DashboardStats";
import { CalendarFilter } from "@/components/CalendarFilter";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { AttachmentButton } from "@/components/AttachmentManager";
import { PurchaseOrderUpload } from "@/components/PurchaseOrderUpload";
import { AvanzadaSelect } from "@/components/AvanzadaSelect";
import { DateTimeRangeEditor } from "@/components/DateTimeRangeEditor";
import { EditableCell, CellType } from "@/components/EditableCell";
import { ClienteAutocomplete } from "@/components/ClienteAutocomplete";
import { rellenoAlCambiarCliente } from "@/lib/contactosCliente";
import { ColumnManagerDialog, ColumnConfig } from "@/components/ColumnManagerDialog";
import { EventLink } from "@/components/EventLink";
import { useGlobalColumns } from "@/hooks/useGlobalColumns";
import { anclarPrimero, renombrar } from "@/lib/columnasPanel";
import { useUserRole } from "@/hooks/useUserRole";
import { useAuth } from "@/contexts/AuthContext";
import { MisPendientesDirectivo } from "@/components/MisPendientesDirectivo";
import { useProjects } from "@/contexts/ProjectsContext";
import { useDateRange } from "@/contexts/DateRangeContext";
import { Project, ProjectStatus, CalendarViewMode } from "@/types";
import { acentoVisualDeEvento, estiloFilaVisual } from "@/lib/coloresProyecto";
import { SelectorColorProyecto } from "@/components/SelectorColorProyecto";
import { FacturaCelda } from "@/components/FacturaEvento";
import { CostosEventoDialog } from "@/components/CostosEventoDialog";
import { DetalleEventoDialog } from "@/components/DetalleEventoDialog";
import { ProductorSelect } from "@/components/ProductorSelect";
import { CostoEvento } from "@/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, Eye, Loader2, Plus, RotateCcw, Search, Settings, Trash2, TrendingUp, Receipt, Paperclip } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { format, parseISO, startOfDay, endOfDay, startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear, isWithinInterval } from "date-fns";
import { es } from "date-fns/locale";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { FiltroProductor, pasaFiltroDeProductor } from "@/components/FiltroProductor";
import { useUsuariosRegistrados } from "@/hooks/useUsuariosRegistrados";
import { ESTADOS } from "@/lib/estadosEvento";
import { lineasReales, marcadoSinTerceros, totalDeCostos } from "@/lib/costosEvento";
import { FiltroComercial, pasaFiltroDeComercial } from "@/components/FiltroComercial";
import { FacturacionSelect } from "@/components/FacturacionSelect";
import { puedeGestionarFactura } from "@/lib/permisosFactura";

interface SmartSuggestion {
  type: string;
  label: string;
  value: string;
  displayLabel: string;
}

const normalize = (str: string) => str.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

type SortDirection = "asc" | "desc" | null;
type EmptyPlacement = "last" | "first";

const KNOWN_ESTADOS_DIR = ["Por Ejecutar", "En Progreso", "Facturado", "Completado", "Cancelado"];
const KNOWN_AVANZADA = ["No se hizo", "Se hizo", "No es necesario"];

/**
 * Celda de Costos: el total si hay algo cargado, o la invitacion a cargarlo.
 * Se saca a su propio componente porque se dibuja una vez por fila.
 */
const BotonCostos = ({
  proyecto,
  onAbrir,
}: {
  proyecto: Project;
  onAbrir: (id: string) => void;
}) => {
  const lineas = lineasReales(proyecto.costos);
  const total = totalDeCostos(proyecto.costos);
  const sinTerceros = marcadoSinTerceros(proyecto.costos);
  const soportes = (proyecto.costosAdjuntos || []).length;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-7 w-full justify-start px-1.5 text-xs"
      onClick={(e) => {
        e.stopPropagation();
        onAbrir(proyecto.id);
      }}
      title={
        [
          sinTerceros
            ? "Marcado: el evento no tuvo costos de terceros"
            : lineas.length > 0
              ? `${lineas.length} costo${lineas.length === 1 ? "" : "s"} cargado${lineas.length === 1 ? "" : "s"}`
              : "Cargar los costos del evento",
          soportes > 0 ? `${soportes} soporte${soportes === 1 ? "" : "s"}` : "",
        ]
          .filter(Boolean)
          .join(" · ")
      }
    >
      <Receipt className="mr-1 h-3.5 w-3.5 shrink-0 opacity-70" />
      {total > 0 ? (
        <span className="truncate font-mono tabular-nums">
          $ {total.toLocaleString("es-CO")}
        </span>
      ) : sinTerceros ? (
        <span className="truncate text-muted-foreground">Sin costos</span>
      ) : (
        <span className="truncate text-muted-foreground">Cargar costos</span>
      )}
      {soportes > 0 && (
        <Paperclip className="ml-1 h-3 w-3 shrink-0 opacity-60" />
      )}
    </Button>
  );
};

/**
 * vistaInicial: con "dashboard" abre directo en la pestana Dashboard. Asi se
 * usa en la ruta /dashboard, que tiene su propio boton en el menu.
 */
const PanelDirectivo = ({ vistaInicial = "tabla" }: { vistaInicial?: "tabla" | "gantt" | "dashboard" } = {}) => {
  const navigate = useNavigate();
  const { canEditStructure, role, canEditDirectivo, canEditPersonal } = useUserRole();
  const { user } = useAuth();
  const { projects, loading, updateProject: contextUpdateProject, updateProjectMultiple, addProject, softDeleteProject, restoreProject } = useProjects();
  const { globalDateRange, setGlobalDateRange, globalViewMode, setGlobalViewMode, globalSelectedDate, setGlobalSelectedDate } = useDateRange();
  const isAdmin = role?.toLowerCase() === "administrador";
  // El boton "Dashboard" del menu abre en el MES actual: el filtro de fechas
  // se comparte entre paneles y casi siempre venia en "Semana", y las ventas
  // de una semana se leian como si fueran las del mes.
  useEffect(() => {
    if (vistaInicial !== "dashboard") return;
    setGlobalViewMode("month");
    setGlobalSelectedDate(new Date());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vistaInicial]);
  const [costosDeProyectoId, setCostosDeProyectoId] = useState<string | null>(null);
  const [fichaDeProyectoId, setFichaDeProyectoId] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const [searchTerm, setSearchTerm] = useState("");
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [columnManagerOpen, setColumnManagerOpen] = useState(false);
  const [highlightedProjectId, setHighlightedProjectId] = useState<string | null>(null);
  // Modo foco: desde "Mis pendientes" se llega a UN evento para ajustarlo.
  // /panel-directivo?eventId=...&abrir=costos muestra solo ese evento (sin
  // importar filtros ni fechas) y, si se pide, abre su ventana de costos.
  const [searchParams, setSearchParams] = useSearchParams();
  const [focoId, setFocoId] = useState<string | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const [notaExpandida, setNotaExpandida] = useState<{ evento: string; nota: string } | null>(null);
  
  // Smart search state
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);

  // Sort state
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<SortDirection>(null);
  const [emptyPlacement, setEmptyPlacement] = useState<EmptyPlacement>("last");
  
  // Column management state - persisted to localStorage
  const defaultColumns: ColumnConfig[] = [
    { key: "productor", header: "Productor", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 0 },
    { key: "centroCostos", header: "CC", type: "text" as CellType, width: "60px", visible: true, isCustom: false, order: 1 },
    { key: "cliente", header: "Cliente", type: "text" as CellType, width: "120px", visible: true, isCustom: false, order: 2 },
    { key: "contactoCliente", header: "Contacto", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 2.5 },
    { key: "evento", header: "Evento", type: "text" as CellType, width: "140px", visible: true, isCustom: false, order: 3 },
    { key: "avanzada", header: "Avanzada", type: "select" as CellType, width: "115px", visible: true, isCustom: false, order: 4, options: ["No se hizo", "Se hizo", "No es necesario"] },
    { key: "fechaMontaje", header: "Montaje", type: "date" as CellType, width: "80px", visible: true, isCustom: false, order: 5 },
    { key: "fechaEjecucion", header: "Ejecución", type: "date" as CellType, width: "80px", visible: true, isCustom: false, order: 6 },
    { key: "fechaDesmontaje", header: "Desmontaje", type: "date" as CellType, width: "85px", visible: true, isCustom: false, order: 7 },
    { key: "estado", header: "Estado", type: "select" as CellType, width: "150px", visible: true, isCustom: false, order: 8 },
    { key: "estadoFacturacion", header: "Facturación", type: "select" as CellType, width: "130px", visible: true, isCustom: false, order: 8.5 },
    { key: "ingresoBruto", header: "Ing. Bruto", type: "number" as CellType, width: "110px", visible: true, isCustom: false, order: 9 },
    { key: "ingresoTotal", header: "Ing. Total", type: "number" as CellType, width: "110px", visible: true, isCustom: false, order: 10 },
    { key: "cotizaciones", header: "OC o Cotización", type: "file" as CellType, width: "115px", visible: true, isCustom: false, order: 11 },
    { key: "personalNomina", header: "Personal", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 12.5 },
    { key: "costos", header: "Costos", type: "text" as CellType, width: "110px", visible: true, isCustom: false, order: 13 },
    { key: "numFactura", header: "#Fact.", type: "text" as CellType, width: "65px", visible: true, isCustom: false, order: 14 },
    { key: "notas", header: "Notas", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 15 },
    { key: "panelGeneral", header: "Panel", type: "text" as CellType, width: "60px", visible: true, isCustom: false, order: 16 },
  ];
  const { columns: managedColumns, setColumns: setManagedColumns, loading: columnsLoading, isAdmin: canModifyStructure } = useGlobalColumns("panel-directivo", defaultColumns);
  
  // Calendar filter state - using global context
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | "todos">("todos");
  // "todos", un nombre, o SIN_PRODUCTOR. Ver FiltroProductor.
  const [filtroProductor, setFiltroProductor] = useState("todos");
  const [filtroComercial, setFiltroComercial] = useState("todos");
  // Los nombres registrados los necesita el filtro para separar los nombres
  // escritos a mano que no corresponden a ningun usuario.
  const { usuarios: usuariosDelFiltro } = useUsuariosRegistrados();
  const nombresRegistrados = useMemo(
    () => usuariosDelFiltro.map((u) => u.nombre),
    [usuariosDelFiltro]
  );
  
  // Computed dateRange from global context
  const dateRange = globalDateRange?.from && globalDateRange?.to 
    ? { start: globalDateRange.from, end: globalDateRange.to } 
    : undefined;

  const updateProject = (projectId: string, field: string, value: any) => {
    contextUpdateProject(projectId, field, value);
  };

  const getDateRange = () => {
    if (globalViewMode === "custom" && dateRange) {
      return dateRange;
    }
    switch (globalViewMode) {
      case "day":
        return { start: startOfDay(globalSelectedDate), end: endOfDay(globalSelectedDate) };
      case "week":
        return { start: startOfWeek(globalSelectedDate, { weekStartsOn: 1 }), end: endOfWeek(globalSelectedDate, { weekStartsOn: 1 }) };
      case "month":
        return { start: startOfMonth(globalSelectedDate), end: endOfMonth(globalSelectedDate) };
      case "quarter":
        return { start: startOfQuarter(globalSelectedDate), end: endOfQuarter(globalSelectedDate) };
      case "year":
        return { start: startOfYear(globalSelectedDate), end: endOfYear(globalSelectedDate) };
      default:
        return { start: startOfMonth(globalSelectedDate), end: endOfMonth(globalSelectedDate) };
    }
  };

  // Smart search: parse search tokens
  const searchTokens = useMemo(() => {
    return searchTerm.split(',').map(t => t.trim()).filter(Boolean).map(t => normalize(t));
  }, [searchTerm]);

  const currentToken = useMemo(() => {
    const parts = searchTerm.split(',');
    return parts[parts.length - 1].trim().toLowerCase();
  }, [searchTerm]);

  // Unique values for autocomplete
  const uniqueClientes = useMemo(() => {
    const set = new Set<string>();
    projects.forEach(p => { if (!p.isDeleted && p.cliente) set.add(p.cliente); });
    return Array.from(set).sort();
  }, [projects]);

  const uniqueEventos = useMemo(() => {
    const set = new Set<string>();
    projects.forEach(p => { if (!p.isDeleted && p.evento) set.add(p.evento); });
    return Array.from(set).sort();
  }, [projects]);

  const uniqueCCs = useMemo(() => {
    const set = new Set<string>();
    projects.forEach(p => { if (!p.isDeleted && p.centroCostos) set.add(p.centroCostos); });
    return Array.from(set).sort();
  }, [projects]);

  // Autocomplete suggestions
  const suggestions = useMemo((): SmartSuggestion[] => {
    if (currentToken.length < 1) return [];
    const results: SmartSuggestion[] = [];
    const nt = normalize(currentToken);

    KNOWN_ESTADOS_DIR.filter(e => normalize(e).includes(nt)).forEach(e => {
      results.push({ type: 'estado', label: 'Estado', value: e, displayLabel: e });
    });
    KNOWN_AVANZADA.filter(a => normalize(a).includes(nt)).forEach(a => {
      results.push({ type: 'avanzada', label: 'Avanzada', value: a, displayLabel: a });
    });
    uniqueClientes.filter(c => normalize(c).includes(nt)).slice(0, 5).forEach(c => {
      results.push({ type: 'cliente', label: 'Cliente', value: c, displayLabel: c });
    });
    uniqueEventos.filter(e => normalize(e).includes(nt)).slice(0, 5).forEach(e => {
      results.push({ type: 'evento', label: 'Evento', value: e, displayLabel: e });
    });
    uniqueCCs.filter(c => normalize(c).includes(nt)).slice(0, 5).forEach(c => {
      results.push({ type: 'cc', label: 'CC', value: c, displayLabel: c });
    });

    // Special: "con factura" / "sin factura" / "con cotización" / "sin cotización" / "con orden" / "sin orden"
    const specials = [
      { keyword: "con factura", value: "con:factura", label: "Con #Factura" },
      { keyword: "sin factura", value: "sin:factura", label: "Sin #Factura" },
      { keyword: "con cotizacion", value: "con:cotizacion", label: "Con Cotización" },
      { keyword: "sin cotizacion", value: "sin:cotizacion", label: "Sin Cotización" },
      { keyword: "con orden", value: "con:orden", label: "Con Orden de Compra" },
      { keyword: "sin orden", value: "sin:orden", label: "Sin Orden de Compra" },
    ];
    specials.filter(s => normalize(s.keyword).includes(nt) || normalize(s.label).includes(nt)).forEach(s => {
      results.push({ type: 'special', label: 'Filtro', value: s.value, displayLabel: s.label });
    });

    return results.slice(0, 12);
  }, [currentToken, uniqueClientes, uniqueEventos, uniqueCCs]);

  const handleSelectSuggestion = useCallback((suggestion: SmartSuggestion) => {
    const parts = searchTerm.split(',');
    parts.pop();
    const newValue = parts.length > 0
      ? parts.map(p => p.trim()).join(', ') + ', ' + suggestion.value
      : suggestion.value;
    setSearchTerm(newValue + ', ');
    setShowSuggestions(false);
    setSelectedSuggestionIndex(-1);
    inputRef.current?.focus();
  }, [searchTerm]);

  const handleSearchKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (!showSuggestions || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedSuggestionIndex(prev => prev < suggestions.length - 1 ? prev + 1 : 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedSuggestionIndex(prev => prev > 0 ? prev - 1 : suggestions.length - 1);
    } else if (e.key === 'Enter' && selectedSuggestionIndex >= 0) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[selectedSuggestionIndex]);
    } else if (e.key === 'Escape') {
      setShowSuggestions(false);
    }
  }, [showSuggestions, suggestions, selectedSuggestionIndex, handleSelectSuggestion]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        suggestionsRef.current && !suggestionsRef.current.contains(event.target as Node) &&
        inputRef.current && !inputRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (suggestions.length > 0 && currentToken.length >= 2) {
      setShowSuggestions(true);
      setSelectedSuggestionIndex(-1);
    } else {
      setShowSuggestions(false);
    }
  }, [suggestions, currentToken]);

  // Los mismos filtros de la tabla, menos el de fechas. El tablero los usa para
  // la grafica por mes y para comparar con el periodo anterior.
  const proyectosSinFiltroDeFecha = useMemo(
    () =>
      projects.filter(
        (p) =>
          !p.isDeleted &&
          (statusFilter === "todos" || p.estado === statusFilter) &&
          pasaFiltroDeProductor(p, filtroProductor, nombresRegistrados) &&
          pasaFiltroDeComercial(p, filtroComercial)
      ),
    [projects, statusFilter, filtroProductor, nombresRegistrados, filtroComercial]
  );

  const filteredProjects = useMemo(() => {
    if (focoId) return projects.filter((p) => p.id === focoId);
    let result = projects.filter((p) => {
      const matchesDeleted = showDeleted || !p.isDeleted;
      const matchesStatus = statusFilter === "todos" || p.estado === statusFilter;
      const matchesProductor = pasaFiltroDeProductor(p, filtroProductor, nombresRegistrados);
      const matchesComercial = pasaFiltroDeComercial(p, filtroComercial);

      const range = getDateRange();
      const projectStart = parseISO(p.fechaMontajeInicio);
      const projectEnd = parseISO(p.fechaEjecucionFin);
      const matchesDate = 
        isWithinInterval(projectStart, range) ||
        isWithinInterval(projectEnd, range) ||
        (projectStart <= range.start && projectEnd >= range.end);

      if (!matchesDeleted || !matchesStatus || !matchesProductor || !matchesComercial || !matchesDate) return false;

      // Smart search: check each token
      if (searchTokens.length === 0) return true;
      
      return searchTokens.every(token => {
        // Special filters
        if (token === "con:factura") return !!p.numFactura && p.numFactura.trim() !== "";
        if (token === "sin:factura") return !p.numFactura || p.numFactura.trim() === "";
        if (token === "con:cotizacion") return (p.cotizaciones || []).length > 0;
        if (token === "sin:cotizacion") return (p.cotizaciones || []).length === 0;
        if (token === "con:orden") return (p.ordenesCompra || []).length > 0;
        if (token === "sin:orden") return (p.ordenesCompra || []).length === 0;
        
        // General text search across all fields
        return (
          normalize(p.cliente || "").includes(token) ||
          normalize(p.evento || "").includes(token) ||
          normalize(p.centroCostos || "").includes(token) ||
          normalize(p.estado || "").includes(token) ||
          normalize(p.avanzada || "").includes(token) ||
          normalize(p.numFactura || "").includes(token) ||
          normalize(p.notas || "").includes(token)
        );
      });
    });

    // Sort
    if (sortColumn && sortDirection) {
      result = [...result].sort((a, b) => {
        const getVal = (proj: Project): string | number => {
          switch (sortColumn) {
            case "numFactura": return proj.numFactura || "";
            case "cliente": return proj.cliente || "";
            case "evento": return proj.evento || "";
            case "centroCostos": return proj.centroCostos || "";
            case "estado": return proj.estado || "";
            case "estadoFacturacion": return proj.estadoFacturacion || "";
            case "avanzada": return proj.avanzada || "";
            case "ingresoBruto": return proj.ingresoBruto || 0;
            case "ingresoTotal": return proj.ingresoTotal || 0;
            case "cotizaciones": return (proj.cotizaciones || []).length;
            case "ordenCompra": return (proj.ordenesCompra || []).length;
            case "costos": return totalDeCostos(proj.costos);
            case "productor": return proj.productor || "";
            case "notas": return proj.notas || "";
            case "fechaMontaje": return proj.fechaMontajeInicio || "";
            case "fechaEjecucion": return proj.fechaEjecucionInicio || "";
            case "fechaDesmontaje": return proj.fechaDesmontajeInicio || "";
            default: return (proj as any)[sortColumn] || "";
          }
        };

        const valA = getVal(a);
        const valB = getVal(b);
        
        const emptyA = valA === "" || valA === 0;
        const emptyB = valB === "" || valB === 0;

        // Empty placement
        if (emptyA && !emptyB) return emptyPlacement === "last" ? 1 : -1;
        if (!emptyA && emptyB) return emptyPlacement === "last" ? -1 : 1;
        if (emptyA && emptyB) return 0;

        const dir = sortDirection === "asc" ? 1 : -1;
        if (typeof valA === "number" && typeof valB === "number") return (valA - valB) * dir;
        return String(valA).localeCompare(String(valB)) * dir;
      });
    }

    return result;
  }, [projects, showDeleted, statusFilter, filtroProductor, searchTokens, sortColumn, sortDirection, emptyPlacement, globalSelectedDate, globalViewMode, globalDateRange, focoId]);

  useEffect(() => {
    const id = searchParams.get("eventId");
    if (!id || projects.length === 0) return;
    const abrir = searchParams.get("abrir");
    if (projects.some((p) => p.id === id)) {
      setFocoId(id);
      setHighlightedProjectId(id);
      if (abrir === "costos") setCostosDeProyectoId(id);
    }
    setSearchParams({}, { replace: true });
  }, [searchParams, projects, setSearchParams]);
  const eventoEnFoco = focoId ? projects.find((p) => p.id === focoId) : undefined;

  const handleColumnSort = (columnKey: string) => {
    if (sortColumn === columnKey) {
      if (sortDirection === "asc") setSortDirection("desc");
      else if (sortDirection === "desc") { setSortColumn(null); setSortDirection(null); }
    } else {
      setSortColumn(columnKey);
      setSortDirection("asc");
    }
  };

  const toggleEmptyPlacement = () => {
    setEmptyPlacement(prev => prev === "last" ? "first" : "last");
  };

  const handleSoftDelete = async (project: Project) => {
    if (!user) return;
    await softDeleteProject(project.id, user.email || "", user.id);
  };

  const handleRestore = async (project: Project) => {
    await restoreProject(project.id);
  };

  const getRowClassName = (project: Project) => {
    if (project.isDeleted) {
      return "row-deleted";
    }
    return "";
  };

  const handleProjectCreate = async (newProject: Partial<Project>) => {
    await addProject(newProject);
  };

  /**
   * Del calendario a la fila del evento en la tabla.
   *
   * Cambiar de pestana no bastaba: con doscientos eventos la fila resaltada
   * quedaba a varias pantallas de distancia y tocaba buscarla a mano, que es
   * justo lo que el boton dice ahorrar.
   */
  const handleGanttProjectClick = (projectId: string) => {
    setHighlightedProjectId(projectId);
    const tabTrigger = document.querySelector('[value="tabla"]') as HTMLElement;
    if (tabTrigger) tabTrigger.click();

    // La tabla se dibuja despues del cambio de pestana, asi que la fila aun no
    // existe en este momento. Se reintenta unas cuantas veces y se abandona:
    // mejor quedarse arriba que dejar un temporizador vivo si el evento esta
    // filtrado y su fila no va a aparecer nunca.
    let intentos = 0;
    const buscar = () => {
      const fila = document.querySelector(`[data-project-id="${projectId}"]`);
      if (fila) {
        fila.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
      if (++intentos < 10) setTimeout(buscar, 80);
    };
    setTimeout(buscar, 80);
  };

  // Define base columns with their configurations
  const baseColumnDefs: ColumnConfig[] = useMemo(() => [
    { key: "productor", header: "Productor", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 0 },
    { key: "centroCostos", header: "CC", type: "text" as CellType, width: "70px", visible: true, isCustom: false, order: 1 },
    { key: "cliente", header: "Cliente", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 2 },
    { key: "contactoCliente", header: "Contacto", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 2.5 },
    { key: "evento", header: "Evento", type: "text" as CellType, width: "150px", visible: true, isCustom: false, order: 3 },
    { key: "avanzada", header: "Avanzada", type: "select" as CellType, width: "110px", visible: true, isCustom: false, order: 4 },
    { key: "fechaMontaje", header: "Montaje", type: "date" as CellType, width: "90px", visible: true, isCustom: false, order: 5 },
    { key: "fechaEjecucion", header: "Ejecución", type: "date" as CellType, width: "90px", visible: true, isCustom: false, order: 6 },
    { key: "fechaDesmontaje", header: "Desmontaje", type: "date" as CellType, width: "95px", visible: true, isCustom: false, order: 7 },
    { key: "estado", header: "Estado", type: "select" as CellType, width: "150px", visible: true, isCustom: false, order: 8 },
    { key: "estadoFacturacion", header: "Facturación", type: "select" as CellType, width: "130px", visible: true, isCustom: false, order: 8.5 },
    { key: "ingresoBruto", header: "Ing. Bruto", type: "number" as CellType, width: "90px", visible: true, isCustom: false, order: 9 },
    { key: "ingresoTotal", header: "Ing. Total", type: "number" as CellType, width: "90px", visible: true, isCustom: false, order: 10 },
    { key: "cotizaciones", header: "OC o Cotización", type: "file" as CellType, width: "125px", visible: true, isCustom: false, order: 11 },
    { key: "personalNomina", header: "Personal", type: "text" as CellType, width: "130px", visible: true, isCustom: false, order: 12.5 },
    { key: "costos", header: "Costos", type: "text" as CellType, width: "110px", visible: true, isCustom: false, order: 13 },
    { key: "numFactura", header: "#Factura", type: "text" as CellType, width: "75px", visible: true, isCustom: false, order: 14 },
    { key: "notas", header: "Notas", type: "text" as CellType, width: "110px", visible: true, isCustom: false, order: 15 },
  ], []);

  // Get all columns (base + managed) - direct calculation for immediate updates
  // OC salio del Panel Directivo: la orden de compra se sigue cargando desde
  // Panel General y Panel Operaciones, y los archivos ya subidos siguen ahi.
  // Se filtra ademas de quitarla de los valores por defecto, porque la
  // estructura guardada en panel_column_configs manda sobre ellos y traeria la
  // columna de vuelta.
  const COLUMNAS_RETIRADAS = ["ordenCompra"];
  // Con la columna OC fuera de este panel, la de archivos carga las dos cosas:
  // el titulo lo dice para que nadie busque la OC donde ya no esta.
  const allColumnConfigs = renombrar(
    anclarPrimero(
      (managedColumns.length > 0 ? managedColumns : baseColumnDefs)
        .filter((col) => !COLUMNAS_RETIRADAS.includes(col.key)),
      "productor"
    ),
    { cotizaciones: "OC o Cotización" }
  );

  // Handle columns change from manager - force new array reference
  const handleColumnsChange = (newColumns: ColumnConfig[]) => {
    logger.debug('[PanelDirectivo] Received column changes:', newColumns.length, newColumns);
    const copiedColumns = newColumns.map(col => ({ ...col }));
    setManagedColumns(copiedColumns);
  };

  // Initialize managed columns if empty
  const initializeColumns = () => {
    if (managedColumns.length === 0) {
      setManagedColumns(baseColumnDefs);
    }
    setColumnManagerOpen(true);
  };

  // Build render functions for columns
  const canEditDir = canEditDirectivo();
  // La columna de Facturacion necesita la columna estado_facturacion en la
  // base. Mientras no exista, el campo llega undefined en todos los eventos y
  // la columna no se dibuja. Asi este codigo se puede publicar ANTES de
  // correr la migracion sin que nadie vea un control que falla al guardar: en
  // cuanto el SQL corra, la columna aparece sola.
  const columnaFacturacionLista = projects.some(
    (p) => p.estadoFacturacion !== undefined
  );
  const puedeEditarNomina = canEditPersonal();
  const getColumnRender = (colConfig: ColumnConfig) => {
    // Personal del evento: lo edita quien tenga permiso de personal, aunque no
    // pueda editar el resto del Panel Directivo (igual que en el General).
    if (colConfig.key === "personalNomina") {
      return (p: Project) => (
        <PersonalNominaSelect
          value={p.personal}
          onChange={(personal) => updateProject(p.id, "personal", personal)}
          disabled={!puedeEditarNomina}
        />
      );
    }
    // Special render functions for specific columns
    if (!canEditDir) {
      // Read-only mode for users without directivo edit permission
      switch (colConfig.key) {
        case "centroCostos":
          // AUX BBM sube los centros de costos aunque no edite el resto del panel.
          return (p: Project) =>
            puedeVerificarCostos(user?.email) ? (
              <EditableCell
                value={p.centroCostos}
                type="text"
                onChange={(value) => updateProject(p.id, "centroCostos", value)}
                className="font-mono"
                placeholder="Ej: 3-00814"
              />
            ) : (
              <span className="text-xs font-mono">{p.centroCostos || "—"}</span>
            );
        case "numFactura":
          return (p: Project) => <FacturaCelda proyecto={p} soloLectura onGuardar={async () => {}} />;
        case "contactoCliente":
          return (p: Project) => <ContactoCliente proyecto={p} soloLectura onGuardar={() => {}} />;
        case "cliente":
          return (p: Project) => <span className="text-xs">{p.cliente || "—"}</span>;
        case "evento":
          return (p: Project) => (
            <EventLink eventId={p.id} eventName={p.evento} isDeleted={p.isDeleted} className="font-medium" source="directivo" />
          );
        case "avanzada":
          return (p: Project) => {
            const labels: Record<string, string> = { "NO_SE_HIZO": "No se hizo", "SE_HIZO": "Se hizo", "NO_ES_NECESARIO": "No es necesario" };
            return <Badge variant="outline" className="text-xs">{labels[p.avanzada] || p.avanzada || "—"}</Badge>;
          };
        case "fechaMontaje":
          return (p: Project) => p.fechaMontajeInicio ? (
            <div className="text-xs">
              <div>{format(parseISO(p.fechaMontajeInicio), "dd MMM", { locale: es })}</div>
              <div className="text-muted-foreground">- {format(parseISO(p.fechaMontajeFin), "dd MMM", { locale: es })}</div>
            </div>
          ) : <span className="text-xs text-muted-foreground">—</span>;
        case "fechaEjecucion":
          return (p: Project) => p.fechaEjecucionInicio ? (
            <div className="text-xs">
              <div>{format(parseISO(p.fechaEjecucionInicio), "dd MMM", { locale: es })}</div>
              <div className="text-muted-foreground">- {format(parseISO(p.fechaEjecucionFin), "dd MMM", { locale: es })}</div>
            </div>
          ) : <span className="text-xs text-muted-foreground">—</span>;
        case "fechaDesmontaje":
          return (p: Project) => p.fechaDesmontajeInicio && p.fechaDesmontajeFin ? (
            <div className="text-xs">
              <div>{format(parseISO(p.fechaDesmontajeInicio), "dd MMM", { locale: es })}</div>
              <div className="text-muted-foreground">- {format(parseISO(p.fechaDesmontajeFin), "dd MMM", { locale: es })}</div>
            </div>
          ) : <span className="text-xs text-muted-foreground">—</span>;
        case "estado":
          return (p: Project) => {
            const statusLabels: Record<string, string> = Object.fromEntries(
              ESTADOS.map((e) => [e.value, e.label])
            );
            return <Badge variant="outline" className="text-xs">{statusLabels[p.estado] || p.estado}</Badge>;
          };
        case "estadoFacturacion":
          return (p: Project) => (
            <FacturacionSelect
              value={p.estadoFacturacion}
              onChange={(v) => updateProject(p.id, "estadoFacturacion", v)}
              disabled={!canEditDir || !puedeGestionarFactura(user?.email)}
            />
          );
        case "ingresoBruto":
          return (p: Project) => <span className="text-xs font-mono">{p.ingresoBruto ? `$ ${p.ingresoBruto.toLocaleString("es-CO")}` : "—"}</span>;
        case "ingresoTotal":
          return (p: Project) => <span className="text-xs font-mono text-primary">{p.ingresoTotal ? `$ ${p.ingresoTotal.toLocaleString("es-CO")}` : "—"}</span>;
        case "cotizaciones":
          return (p: Project) => <span className="text-xs">{(p.cotizaciones || []).length > 0 ? `${(p.cotizaciones || []).length} archivo(s)` : "—"}</span>;
        case "ordenCompra":
          return (p: Project) => <span className="text-xs">{(p.ordenesCompra || []).length > 0 ? `${(p.ordenesCompra || []).length} archivo(s)` : "—"}</span>;
        case "costos":
          return (p: Project) => <BotonCostos proyecto={p} onAbrir={setCostosDeProyectoId} />;
        case "productor":
          return (p: Project) => <ProductorSelect value={p.productor} onChange={() => {}} disabled />;
        case "notas":
          return (p: Project) => (
            <div className="flex items-center gap-1 max-w-[150px]">
              <span className="text-xs truncate">{p.notas || "—"}</span>
              {p.notas && p.notas.trim() && (
                <button onClick={() => setNotaExpandida({ evento: p.evento, nota: p.notas })} className="shrink-0 p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors" title="Ver nota completa">
                  <Eye className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          );
        default:
          return (p: Project) => <span className="text-xs">{(p as any)[colConfig.key] || "—"}</span>;
      }
    }
    switch (colConfig.key) {
      case "centroCostos":
        return (p: Project) => (
          <EditableCell
            value={p.centroCostos}
            type="text"
            onChange={(value) => updateProject(p.id, "centroCostos", value)}
            className="font-mono"
            placeholder="Ej: 3-00814"
          />
        );
      case "numFactura":
        // El numero de factura ya no se escribe: se sube la factura y se lee.
        return (p: Project) => (
          <FacturaCelda
            proyecto={p}
            soloLectura={!canEditDir}
            onGuardar={(cambios) => updateProjectMultiple(p.id, cambios)}
          />
        );
      case "contactoCliente":
        return (p: Project) => (
          <ContactoCliente proyecto={p} onGuardar={(c) => updateProjectMultiple(p.id, c)} />
        );
      case "cliente":
        return (p: Project) => (
          <ClienteAutocomplete
            value={p.cliente}
            onChange={(value) => updateProjectMultiple(p.id, rellenoAlCambiarCliente(projects, p, value))}
          />
        );
      case "evento":
        return (p: Project) => (
          <EventLink
            eventId={p.id}
            eventName={p.evento}
            isDeleted={p.isDeleted}
            className="font-medium"
            source="directivo"
          />
        );
      case "avanzada":
        return (p: Project) => (
          <AvanzadaSelect
            value={p.avanzada}
            onChange={(value) => updateProject(p.id, "avanzada", value)}
          />
        );
      case "fechaMontaje":
        return (p: Project) => (
          <DateTimeRangeEditor
            type="montaje"
            value={{
              fechaInicio: p.fechaMontajeInicio,
              fechaFin: p.fechaMontajeFin,
              horaInicio: p.horaMontajeInicio,
              horaFin: p.horaMontajeFin,
            }}
            onChange={(value) => {
              updateProjectMultiple(p.id, {
                fechaMontajeInicio: value.fechaInicio,
                fechaMontajeFin: value.fechaFin,
                horaMontajeInicio: value.horaInicio,
                horaMontajeFin: value.horaFin,
              });
            }}
            displayValue={
              <div className="text-xs">
                <div>{format(parseISO(p.fechaMontajeInicio), "dd MMM", { locale: es })}</div>
                <div className="text-muted-foreground">
                  - {format(parseISO(p.fechaMontajeFin), "dd MMM", { locale: es })}
                </div>
                {p.horaMontajeInicio && (
                  <div className="text-[10px] text-muted-foreground">
                    {p.horaMontajeInicio} - {p.horaMontajeFin}
                  </div>
                )}
              </div>
            }
          />
        );
      case "fechaEjecucion":
        return (p: Project) => (
          <DateTimeRangeEditor
            type="ejecucion"
            value={{
              fechaInicio: p.fechaEjecucionInicio,
              fechaFin: p.fechaEjecucionFin,
              horaInicio: p.horaEjecucionInicio,
              horaFin: p.horaEjecucionFin,
            }}
            onChange={(value) => {
              updateProjectMultiple(p.id, {
                fechaEjecucionInicio: value.fechaInicio,
                fechaEjecucionFin: value.fechaFin,
                horaEjecucionInicio: value.horaInicio,
                horaEjecucionFin: value.horaFin,
              });
            }}
            displayValue={
              <div className="text-xs">
                <div>{format(parseISO(p.fechaEjecucionInicio), "dd MMM", { locale: es })}</div>
                <div className="text-muted-foreground">
                  - {format(parseISO(p.fechaEjecucionFin), "dd MMM", { locale: es })}
                </div>
                {p.horaEjecucionInicio && (
                  <div className="text-[10px] text-muted-foreground">
                    {p.horaEjecucionInicio} - {p.horaEjecucionFin}
                  </div>
                )}
              </div>
            }
          />
        );
      case "fechaDesmontaje":
        return (p: Project) => (
          <DateTimeRangeEditor
            type="desmontaje"
            value={{
              fechaInicio: p.fechaDesmontajeInicio || "",
              fechaFin: p.fechaDesmontajeFin || "",
              horaInicio: p.horaDesmontajeInicio || "",
              horaFin: p.horaDesmontajeFin || "",
            }}
            onChange={(value) => {
              updateProjectMultiple(p.id, {
                fechaDesmontajeInicio: value.fechaInicio,
                fechaDesmontajeFin: value.fechaFin,
                horaDesmontajeInicio: value.horaInicio,
                horaDesmontajeFin: value.horaFin,
              });
            }}
            displayValue={
              p.fechaDesmontajeInicio && p.fechaDesmontajeFin ? (
                <div className="text-xs">
                  <div className="flex items-center gap-1">
                    <div className="w-2 h-2 rounded-sm bg-gantt-desmontaje" />
                    {format(parseISO(p.fechaDesmontajeInicio), "dd MMM", { locale: es })}
                  </div>
                  <div className="text-muted-foreground">
                    - {format(parseISO(p.fechaDesmontajeFin), "dd MMM", { locale: es })}
                  </div>
                </div>
              ) : (
                <span className="text-muted-foreground text-xs hover:text-primary cursor-pointer">+ Agregar</span>
              )
            }
          />
        );
      case "administrativoResponsable":
        return (p: Project) => (
          <EditableCell
            value={p.administrativoResponsable}
            type="text"
            onChange={(value) => updateProject(p.id, "administrativoResponsable", value)}
            placeholder="Asignar responsable"
          />
        );
      case "ingresoTotal":
        return (p: Project) => (
          <EditableCell
            value={p.ingresoTotal}
            type="number"
            onChange={(value) => updateProject(p.id, "ingresoTotal", value)}
            className="text-primary"
            placeholder="$ Ingreso total"
          />
        );
      case "ingresoBruto":
        return (p: Project) => (
          <EditableCell
            value={p.ingresoBruto}
            type="number"
            onChange={(value) => updateProject(p.id, "ingresoBruto", value)}
            placeholder="$ Ingreso bruto"
          />
        );
      case "cotizaciones":
        return (p: Project) => (
          <div className={cn((p.cotizaciones || []).length === 0 && "ring-2 ring-red-500 rounded-md")}>
            <PurchaseOrderUpload
              attachments={p.cotizaciones || []}
              onAttachmentsChange={(attachments) => updateProject(p.id, "cotizaciones", attachments)}
              currentIngresoBruto={p.ingresoBruto}
              currentIngresoTotal={p.ingresoTotal}
              projectId={p.id}
              placeholderText="Cargar CO"
              onDataExtracted={(ingresoBruto, ingresoTotal, inventarioItems) => {
                const existingInventario = p.inventario || [];
                const mergedInventario = inventarioItems && inventarioItems.length > 0
                  ? [...existingInventario, ...inventarioItems]
                  : existingInventario;
                
                updateProjectMultiple(p.id, {
                  ingresoBruto: ingresoBruto ?? undefined,
                  ingresoTotal: ingresoTotal ?? undefined,
                  inventario: mergedInventario.length > 0 ? mergedInventario : undefined,
                });
              }}
            />
          </div>
        );
      case "ordenCompra":
        return (p: Project) => (
          <div className={cn((p.ordenesCompra || []).length === 0 && "ring-2 ring-red-500 rounded-md")}>
            <PurchaseOrderUpload
              attachments={p.ordenesCompra || []}
              onAttachmentsChange={(attachments) => updateProject(p.id, "ordenesCompra", attachments)}
              currentIngresoBruto={p.ingresoBruto}
              currentIngresoTotal={p.ingresoTotal}
              projectId={p.id}
              placeholderText="Cargar OC"
              onDataExtracted={(ingresoBruto, ingresoTotal, inventarioItems) => {
                const existingInventario = p.inventario || [];
                const mergedInventario = inventarioItems && inventarioItems.length > 0
                  ? [...existingInventario, ...inventarioItems]
                  : existingInventario;
                
                updateProjectMultiple(p.id, {
                  ingresoBruto: ingresoBruto ?? undefined,
                  ingresoTotal: ingresoTotal ?? undefined,
                  inventario: mergedInventario.length > 0 ? mergedInventario : undefined,
                });
              }}
            />
          </div>
        );
      case "estado":
        return (p: Project) => (
          <StatusSelect
            value={p.estado}
            onChange={(value) => updateProject(p.id, "estado", value)}
          />
        );
      case "costos":
        return (p: Project) => <BotonCostos proyecto={p} onAbrir={setCostosDeProyectoId} />;
      case "productor":
        return (p: Project) => (
          <ProductorSelect
            value={p.productor}
            onChange={(nombre) => updateProject(p.id, "productor", nombre)}
          />
        );
      case "notas":
        return (p: Project) => (
          <div className="flex items-center gap-1 max-w-[150px]">
            <EditableCell
              value={p.notas}
              type="text"
              onChange={(value) => updateProject(p.id, "notas", value)}
              className="truncate text-xs flex-1 min-w-0"
              placeholder="Agregar nota"
            />
            {p.notas && p.notas.trim() && (
              <button
                onClick={() => setNotaExpandida({ evento: p.evento, nota: p.notas })}
                className="shrink-0 p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                title="Ver nota completa"
              >
                <Eye className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        );
      default:
        // Custom columns use EditableCell
        return (p: Project) => (
          <EditableCell
            value={(p as any)[colConfig.key]}
            type={colConfig.type}
            options={colConfig.options}
            onChange={(value) => updateProject(p.id, colConfig.key, value)}
          />
        );
    }
  };

  const panelColumn = {
    key: "acciones",
    header: "Acciones",
    width: "180px",
    render: (p: Project) => (
      <div className="flex gap-1 items-center">
        {isAdmin && (
          <SelectorColorProyecto
            valor={p.color}
            onCambio={(color) => updateProject(p.id, "color", color)}
          />
        )}
        {p.isDeleted && (
          <Badge variant="destructive" className="text-[10px] px-1 py-0 mr-1">
            ELIMINADO
          </Badge>
        )}
        {isAdmin && !p.isDeleted && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-1.5 text-destructive hover:text-destructive hover:bg-destructive/10"
                onClick={(e) => e.stopPropagation()}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent onClick={(e) => e.stopPropagation()}>
              <AlertDialogHeader>
                <AlertDialogTitle>¿Eliminar evento?</AlertDialogTitle>
                <AlertDialogDescription>
                  El evento "{p.evento}" será marcado como eliminado. Podrás restaurarlo más tarde si es necesario.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={() => handleSoftDelete(p)}
                >
                  Eliminar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
        {isAdmin && p.isDeleted && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-1.5 text-green-600 hover:text-green-600 hover:bg-green-500/10"
            onClick={(e) => {
              e.stopPropagation();
              handleRestore(p);
            }}
            title="Restaurar evento"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    ),
  };

  // Build final columns array with sortable headers
  const columns = (() => {
    const visibleColumns = allColumnConfigs
      .filter(col => col.visible)
      .filter(col => col.key !== "estadoFacturacion" || columnaFacturacionLista)
      .sort((a, b) => a.order - b.order)
      .map(col => ({
        key: col.key,
        label: col.header,
        header: (
          <button
            className="flex items-center gap-1 hover:text-primary transition-colors w-full text-left"
            onClick={(e) => { e.stopPropagation(); handleColumnSort(col.key); }}
            title={`Ordenar por ${col.header}`}
          >
            <span>{col.header}</span>
            {sortColumn === col.key ? (
              sortDirection === "asc" ? <ArrowUp className="h-3 w-3 text-primary" /> : <ArrowDown className="h-3 w-3 text-primary" />
            ) : (
              <ArrowUpDown className="h-3 w-3 opacity-30" />
            )}
          </button>
        ),
        width: col.width,
        render: getColumnRender(col),
        // "Evento" es la columna que se congela al deslizar en horizontal.
        className: col.key === "evento" ? "matrix-sticky-col" : undefined,
      }));
    
    return [...visibleColumns, panelColumn];
  })();

  if (loading) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className={isMobile ? "space-y-2 px-2 pt-1" : "space-y-6"}>
        {/* La ficha del evento, la misma del calendario. Se abre al tocar la
            fila; las celdas que se editan detienen el clic por su cuenta, asi
            que escribir en una casilla no la abre. */}
        <DetalleEventoDialog
          proyecto={projects.find((p) => p.id === fichaDeProyectoId) ?? null}
          open={Boolean(fichaDeProyectoId)}
          onOpenChange={(abierto) => { if (!abierto) setFichaDeProyectoId(null); }}
          mostrarDinero
          // Borrar archivos solo con permiso de editar Directivo. Desde el
          // calendario el detalle se abre sin esta prop y el boton no aparece.
          onGuardarFechas={
            canEditDir && fichaDeProyectoId
              ? (cambios) => updateProjectMultiple(fichaDeProyectoId, cambios)
              : undefined
          }
          onBorrarAdjunto={
            canEditDir
              ? async (campo, adjunto) => {
                  const p = projects.find((x) => x.id === fichaDeProyectoId);
                  if (!p) return;
                  const quedan = (p[campo] || []).filter((a) => a.id !== adjunto.id);
                  await updateProject(p.id, campo, quedan);
                }
              : undefined
          }
        />

        <CostosEventoDialog
          proyecto={projects.find((p) => p.id === costosDeProyectoId) ?? null}
          open={Boolean(costosDeProyectoId)}
          onOpenChange={(abierto) => { if (!abierto) setCostosDeProyectoId(null); }}
          soloLectura={!canEditDir}
          onGuardar={async (costos: CostoEvento[]) => {
            if (costosDeProyectoId) await updateProject(costosDeProyectoId, "costos", costos);
          }}
          onGuardarAdjuntos={async (archivos) => {
            if (costosDeProyectoId) await updateProject(costosDeProyectoId, "costosAdjuntos", archivos);
          }}
        />
        <PanelHeader
          title="Panel Directivo"
          description="Gestión ejecutiva de proyectos y control de ingresos"
          actions={
            <div className={`flex ${isMobile ? 'w-full flex-wrap gap-1.5' : 'gap-2'}`}>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate("/panel-ventas")}
                className={isMobile ? 'h-9 w-full justify-center text-xs' : ''}
              >
                <TrendingUp className={isMobile ? 'h-3.5 w-3.5 mr-1' : 'h-4 w-4 mr-2'} />
                Ventas por comercial
              </Button>
              {isAdmin && (
                <Button 
                  variant="outline" 
                  size="sm" 
                  onClick={initializeColumns}
                  className={isMobile ? 'h-9 flex-1 text-xs px-2.5' : ''}
                >
                  <Settings className={isMobile ? 'h-3.5 w-3.5 mr-1' : 'h-4 w-4 mr-2'} />
                  {isMobile ? 'Columnas' : 'Gestionar Columnas'}
                </Button>
              )}
              <Button 
                size="sm" 
                onClick={() => setNewProjectOpen(true)}
                className={isMobile ? 'h-9 flex-1 text-xs px-2.5' : ''}
              >
                <Plus className={isMobile ? 'h-3.5 w-3.5 mr-1' : 'h-4 w-4 mr-2'} />
                {isMobile ? 'Nuevo' : 'Nuevo Proyecto'}
              </Button>
            </div>
          }
        />

        <MisPendientesDirectivo />

        {eventoEnFoco && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-sm">
            <span className="flex-1">
              Mostrando solo <strong>{eventoEnFoco.evento || "este evento"}</strong>
              {eventoEnFoco.cliente ? ` · ${eventoEnFoco.cliente}` : ""}. Edítalo aquí abajo.
            </span>
            <Button size="sm" variant="outline" className="h-8" onClick={() => { setFocoId(null); setHighlightedProjectId(null); }}>
              Ver todos los eventos
            </Button>
            <Button size="sm" variant="ghost" className="h-8" onClick={() => navigate(-1)}>
              Volver
            </Button>
          </div>
        )}

        {/* Calendar Filter */}
        <CalendarFilter
          viewMode={globalViewMode}
          selectedDate={globalSelectedDate}
          dateRange={dateRange}
          statusFilter={statusFilter}
          onViewModeChange={setGlobalViewMode}
          onDateChange={setGlobalSelectedDate}
          onDateRangeChange={(range) => range ? setGlobalDateRange({ from: range.start, to: range.end }) : setGlobalDateRange(undefined)}
          onStatusChange={setStatusFilter}
        />

        <Tabs key={vistaInicial} defaultValue={vistaInicial} className={isMobile ? "space-y-2" : "space-y-4"}>
          {/* Mobile-optimized: toggle visible without scroll */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            {/* Toggle always visible first on mobile */}
            <div className="flex items-center gap-2 sm:gap-4 flex-wrap">
              <TabsList className={isMobile ? 'w-full h-8' : ''}>
                <TabsTrigger value="tabla" className={isMobile ? 'flex-1 h-7 text-xs px-2.5' : ''}>Tabla</TabsTrigger>
                <TabsTrigger value="gantt" className={isMobile ? 'flex-1 h-7 text-xs px-2.5' : ''}>Calendario</TabsTrigger>
                <TabsTrigger value="dashboard" className={isMobile ? 'flex-1 h-7 text-xs px-2.5' : ''}>Dashboard</TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-2">
                <Switch
                  id="show-deleted"
                  checked={showDeleted}
                  onCheckedChange={setShowDeleted}
                  className={isMobile ? 'scale-90' : ''}
                />
                <Label htmlFor="show-deleted" className={`cursor-pointer whitespace-nowrap ${isMobile ? 'text-xs text-muted-foreground' : 'text-sm text-muted-foreground'}`}>
                  Mostrar eliminados
                </Label>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant={sortColumn === "fechaMontaje" ? "default" : "outline"}
                size="sm"
                onClick={() => handleColumnSort("fechaMontaje")}
                className={`text-xs whitespace-nowrap gap-1.5 ${isMobile ? 'h-8 px-2.5' : 'h-9'}`}
                title={sortColumn === "fechaMontaje" && sortDirection === "asc" ? "Montaje: Más antiguo primero" : sortColumn === "fechaMontaje" && sortDirection === "desc" ? "Montaje: Más reciente primero" : "Ordenar por Montaje"}
              >
                {sortColumn === "fechaMontaje" && sortDirection === "asc" ? <ArrowUp className="h-3.5 w-3.5" /> : sortColumn === "fechaMontaje" && sortDirection === "desc" ? <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUpDown className="h-3.5 w-3.5" />}
                Montaje
              </Button>
              <FiltroProductor
                proyectos={projects}
                value={filtroProductor}
                onChange={setFiltroProductor}
                compacto={isMobile}
              />

              <FiltroComercial
                proyectos={projects}
                value={filtroComercial}
                onChange={setFiltroComercial}
                compacto={isMobile}
              />
              <div className={isMobile ? 'relative w-full' : 'relative w-80'}>
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground z-10" />
                <Input
                  ref={inputRef}
                  placeholder="Buscar: cliente, estado, con factura, sin orden..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  onFocus={() => { if (suggestions.length > 0 && currentToken.length >= 2) setShowSuggestions(true); }}
                  className={isMobile ? 'pl-9 h-8 text-sm' : 'pl-9 h-9'}
                />
                {showSuggestions && suggestions.length > 0 && (
                  <div
                    ref={suggestionsRef}
                    className="absolute top-full left-0 right-0 z-50 mt-1 bg-popover border border-border rounded-md shadow-lg overflow-hidden max-h-64 overflow-y-auto"
                  >
                    {suggestions.map((s, idx) => (
                      <button
                        key={`${s.type}-${s.value}`}
                        className={cn(
                          "w-full text-left px-3 py-2 text-sm flex items-center gap-2 hover:bg-accent transition-colors",
                          idx === selectedSuggestionIndex && "bg-accent"
                        )}
                        onClick={() => handleSelectSuggestion(s)}
                        onMouseEnter={() => setSelectedSuggestionIndex(idx)}
                      >
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">{s.label}</Badge>
                        <span className="truncate">{s.displayLabel}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {sortColumn && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={toggleEmptyPlacement}
                  className="text-xs h-9 whitespace-nowrap"
                  title={`Vacíos: ${emptyPlacement === "last" ? "al final" : "al inicio"}`}
                >
                  {emptyPlacement === "last" ? "Vacíos al final" : "Vacíos al inicio"}
                </Button>
              )}
            </div>
          </div>

          <TabsContent value="tabla" className={isMobile ? "mt-2" : "mt-4"}>
            <div className="panel-card">
              <MatrixTable
                key={`table-${allColumnConfigs.map(c => `${c.key}-${c.visible}-${c.order}`).join('_')}`}
                data={filteredProjects}
                columns={columns}
                onRowClick={(p) => {
                  setHighlightedProjectId(p.id);
                  setFichaDeProyectoId(p.id);
                }}
                highlightedId={highlightedProjectId}
                getRowClassName={getRowClassName}
                mobileKeys={["evento", "cliente", "productor", "fechaMontaje", "fechaEjecucion", "estado", "ingresoTotal", "costos"]}
                mobilePreferenceKey="panel-directivo"
                getRowAccent={acentoVisualDeEvento}
                getRowStyle={estiloFilaVisual}
              />
            </div>
          </TabsContent>

          <TabsContent value="gantt" className="mt-4">
            {/* mostrarDinero: este panel ya ensena los ingresos en su tabla,
                ocultarlos en la ficha seria incoherente. General y Operaciones
                no los muestran, y ahi la ficha tampoco. */}
            <EventCalendar
                projects={filteredProjects}
                startDate={globalSelectedDate}
                onProjectClick={handleGanttProjectClick}
                mostrarDinero
                onEditarFechas={
                  canEditDir
                    ? (id, cambios) => updateProjectMultiple(id, cambios)
                    : undefined
                }
              />
          </TabsContent>

          <TabsContent value="dashboard" className="mt-4">
            <DashboardStats projects={filteredProjects} todos={proyectosSinFiltroDeFecha} rango={getDateRange()} />
          </TabsContent>
        </Tabs>

        <NewProjectDialog
          open={newProjectOpen}
          onOpenChange={setNewProjectOpen}
          onProjectCreate={handleProjectCreate}
        />

        <ColumnManagerDialog
          open={columnManagerOpen}
          onOpenChange={setColumnManagerOpen}
          columns={managedColumns.length > 0 ? managedColumns : defaultColumns}
          onColumnsChange={setManagedColumns}
          panelName="Panel Directivo"
          readOnly={!canModifyStructure}
        />
      </div>

      {/* Dialog para ver nota completa */}
      <Dialog open={!!notaExpandida} onOpenChange={(open) => !open && setNotaExpandida(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">Nota — {notaExpandida?.evento}</DialogTitle>
          </DialogHeader>
          <p className="text-sm whitespace-pre-wrap text-foreground/80 max-h-[60vh] overflow-y-auto">
            {notaExpandida?.nota}
          </p>
        </DialogContent>
      </Dialog>
    </Layout>
  );
};

export default PanelDirectivo;
