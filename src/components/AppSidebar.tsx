import {
  Clock,
  Grid3X3,
  Wrench,
  Users,
  Settings,
  Bot,
  Calendar,
  ChevronRight,
  UserPlus,
  Building2,
  LogOut,
  Loader2,
  FileBarChart,
  Briefcase,
  TrendingUp,
  LayoutGrid,
  Construction,
  Boxes,
  ExternalLink,
  FileSpreadsheet,
  Gauge,
  LayoutDashboard,
} from "lucide-react";
import bbmLogoCompacto from "@/assets/bbm-logo-compacto.png";
import { useNavigate } from "react-router-dom";
import { NavLink } from "@/components/NavLink";
import { useUserRole } from "@/hooks/useUserRole";
import { useAuth } from "@/contexts/AuthContext";
import { puedeExportarCostos } from "@/lib/permisosCostos";
import { puedeVerProductividad } from "@/lib/productividad";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
} from "@/components/ui/sidebar";

interface ItemMenu {
  title: string;
  url: string;
  icon: typeof Briefcase;
  panel?: string;
  externo?: boolean;
  adminOnly?: boolean;
  soloExportadores?: boolean;
  soloDueno?: boolean;
}

const mainNavItems: ItemMenu[] = [
  // Primero: todos marcan su llegada y salida con foto (y ven sus horas).
  { title: "Llegada y salida", url: "/asistencia", icon: Clock },
  { title: "Panel Directivo", url: "/panel-directivo", icon: Briefcase, panel: "directivo" },
  { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard, panel: "directivo" },
  { title: "Panel General", url: "/panel-general", icon: Grid3X3, panel: "general" },
  { title: "Panel Operaciones", url: "/panel-operaciones", icon: Wrench, panel: "operaciones" },
  
  // Reportes salio del menu; en su lugar va Ventas por comercial, que antes
  // era una ventana dentro del Panel Directivo. La ruta /panel-reportes sigue
  // viva y devolver su boton es descomentar la linea de abajo.
  // { title: "Panel de Reportes", url: "/panel-reportes", icon: FileBarChart, panel: "reportes", adminOnly: true },
  { title: "Ventas por comercial", url: "/panel-ventas", icon: TrendingUp, panel: "directivo" },
  { title: "Bodega", url: "/panel-bodega", icon: Boxes, panel: "bodega" },
  { title: "Proveedores", url: "/proveedores", icon: Users, panel: "proveedores" },
  // Solo para las personas que pueden descargar costos (lib/permisosCostos).
  { title: "Exportar costos", url: "/exportar-costos", icon: FileSpreadsheet, soloExportadores: true },
  // Solo Bayron.
  { title: "Productividad", url: "/productividad", icon: Gauge, soloDueno: true },
];

const adminNavItems = [
  { title: "Gestión de Usuarios", url: "/usuarios", icon: UserPlus, panel: "usuarios" },
  { title: "Gestión de Clientes", url: "/clientes", icon: Building2, panel: "clientes" },
  { title: "Creación de Empleados", url: "/empleados", icon: Users, panel: "empleados" },
  { title: "Constructor de Campos", url: "/constructor", icon: Settings, panel: "constructor" },
  { title: "Agentes IA", url: "/agentes-ia", icon: Bot, panel: "agentes" },
];

function SidebarSkeleton() {
  return (
    <div className="space-y-2 px-3">
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-3/4" />
    </div>
  );
}

export function AppSidebar() {
  const { canAccessPanel, canEditStructure, canAccessAdminPage, role, roleLoading } = useUserRole();
  const { signOut, user } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await signOut();
    navigate("/");
  };

  return (
    <Sidebar className="border-r border-sidebar-border">
      {/* Margen arriba de sobra: en algunas pantallas (zoom del navegador,
          barras del sistema) el logo quedaba pegado o cortado por arriba. */}
      <SidebarHeader className="shrink-0 overflow-visible border-b border-sidebar-border px-3 pb-3 pt-5">
        <div className="flex items-center">
          {/* Version sin el descriptor: a esta altura "Experiencias que dejan
              huella" quedaria en unos 6 px. Sin el, los tres renglones del
              nombre se leen bien. */}
          <div className="flex h-14 items-center">
            <img
              src={bbmLogoCompacto}
              alt="Big Brand Moments"
              className="block h-full w-auto max-w-[180px] object-contain"
            />
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent className="px-2">
        {/* Show skeleton while role is loading */}
        {roleLoading ? (
          <SidebarGroup>
            <SidebarGroupLabel className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-3 py-2">
              Cargando...
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarSkeleton />
            </SidebarGroupContent>
          </SidebarGroup>
        ) : (
          <>
            <SidebarGroup>
              <SidebarGroupLabel className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-3 py-2">
                Paneles
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {mainNavItems.map((item) => {
                    // Check admin-only items first
                    if (item.adminOnly && !canEditStructure()) return null;
                    if (item.soloExportadores && !puedeExportarCostos(user?.email)) return null;
                    if (item.soloDueno && !puedeVerProductividad(user?.email)) return null;
                    
                    // Un item sin "panel" es una herramienta abierta a todos
                    // (Plano LED): no hay permiso que consultar.
                    const hasAccess = item.panel ? canAccessPanel(item.panel) : true;
                    // Don't render items user doesn't have access to
                    if (!hasAccess) return null;
                    
                    // Los externos no son rutas de React: se abren aparte.
                    if (item.externo) {
                      return (
                        <SidebarMenuItem key={item.title}>
                          <SidebarMenuButton asChild>
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-3 px-3 py-2 rounded-md transition-colors hover:bg-sidebar-accent"
                              title={`${item.title} — se abre en una pestaña nueva`}
                            >
                              <item.icon className="w-4 h-4" />
                              <span className="text-sm">{item.title}</span>
                              <ExternalLink className="w-3 h-3 ml-auto opacity-40" />
                            </a>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    }

                    return (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton asChild>
                          <NavLink
                            to={item.url}
                            className="flex items-center gap-3 px-3 py-2 rounded-md transition-colors hover:bg-sidebar-accent"
                            activeClassName="bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                          >
                            <item.icon className="w-4 h-4" />
                            <span className="text-sm">{item.title}</span>
                            <ChevronRight className="w-3 h-3 ml-auto opacity-0 group-hover:opacity-100 transition-opacity" />
                          </NavLink>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>

            {/* Admin sections - only visible for administrators */}
            {canEditStructure() && (
              <SidebarGroup>
                <SidebarGroupLabel className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-3 py-2">
                  Administración
                </SidebarGroupLabel>
                <SidebarGroupContent>
                   <SidebarMenu>
                     {adminNavItems.map((item) => {
                       // Check per-page admin permission
                       if (!canAccessAdminPage(item.panel)) return null;
                       
                       return (
                         <SidebarMenuItem key={item.title}>
                           <SidebarMenuButton asChild>
                             <NavLink
                               to={item.url}
                               className="flex items-center gap-3 px-3 py-2 rounded-md transition-colors hover:bg-sidebar-accent"
                               activeClassName="bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                             >
                               <item.icon className="w-4 h-4" />
                               <span className="text-sm">{item.title}</span>
                             </NavLink>
                           </SidebarMenuButton>
                         </SidebarMenuItem>
                       );
                     })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            )}

            {/* Google Calendar - accessible to all roles */}
            <SidebarGroup>
              <SidebarGroupLabel className="text-xs font-medium text-muted-foreground uppercase tracking-wider px-3 py-2">
                Herramientas
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {/* Plano LED y Configurador de Truss: archivos sueltos, no
                      pantallas del PLANNER. Los ve cualquiera que entre y se
                      abren en pestana propia para usar toda la ventana. */}
                  {[
                    { title: "Plano LED", url: "/plano-led/", icon: LayoutGrid },
                    { title: "Configurador de Truss", url: "/configurador-truss/", icon: Construction },
                  ].map((h) => (
                    <SidebarMenuItem key={h.url}>
                      <SidebarMenuButton asChild>
                        <a
                          href={h.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-3 px-3 py-2 rounded-md transition-colors hover:bg-sidebar-accent"
                          title={`${h.title} — se abre en una pestaña nueva`}
                        >
                          <h.icon className="w-4 h-4" />
                          <span className="text-sm">{h.title}</span>
                          <ExternalLink className="w-3 h-3 ml-auto opacity-40" />
                        </a>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                  <SidebarMenuItem>
                    <SidebarMenuButton asChild>
                      <NavLink
                        to="/calendar"
                        className="flex items-center gap-3 px-3 py-2 rounded-md transition-colors hover:bg-sidebar-accent"
                        activeClassName="bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                      >
                        <Calendar className="w-4 h-4" />
                        <span className="text-sm">Google Calendar</span>
                      </NavLink>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}
      </SidebarContent>

      <SidebarFooter className="p-4 border-t border-sidebar-border space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
            {roleLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
            ) : (
              <span className="text-xs font-medium text-primary">
                {role?.charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <div className="flex flex-col">
            {roleLoading ? (
              <Skeleton className="h-4 w-20" />
            ) : (
              <span className="text-xs font-medium text-sidebar-foreground capitalize">{role}</span>
            )}
            <span className="text-xs text-muted-foreground">Usuario activo</span>
          </div>
        </div>
        <Button 
          variant="ghost" 
          size="sm" 
          className="w-full justify-start text-muted-foreground hover:text-foreground"
          onClick={handleLogout}
        >
          <LogOut className="w-4 h-4 mr-2" />
          Cerrar sesión
        </Button>
      </SidebarFooter>
    </Sidebar>
  );
}
