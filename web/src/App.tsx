import {
  AppShell, Badge, EmptyState, Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, Sidebar, SidebarItem, SidebarSection, TopBar, TopBarTools,
} from "@aies-application/scicom-design-system/components";
import { Activity, BookOpen, Bot, ChartColumn, KeyRound, LayoutDashboard, MessageSquareReply, PenLine, Scale, Settings as Gear, SquareKanban, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { NO_KEY, type Overview, useApi } from "./api";
import { ActivityPage } from "./pages/ActivityPage";
import { AgentsPage } from "./pages/AgentsPage";
import { InsightsPage } from "./pages/InsightsPage";
import { JiraPage } from "./pages/JiraPage";
import { KnowledgePage } from "./pages/KnowledgePage";
import { OverviewPage } from "./pages/OverviewPage";
import { PeoplePage } from "./pages/PeoplePage";
import { RepliesPage } from "./pages/RepliesPage";
import { RulesPage } from "./pages/RulesPage";
import { SettingsPage } from "./pages/SettingsPage";
import { StylePage } from "./pages/StylePage";

const PAGES = {
  overview: { label: "Overview", icon: <LayoutDashboard />, page: OverviewPage },
  insights: { label: "Insights", icon: <ChartColumn />, page: InsightsPage },
  replies: { label: "Replies", icon: <MessageSquareReply />, page: RepliesPage },
  people: { label: "People and chats", icon: <Users />, page: PeoplePage },
  style: { label: "Your style", icon: <PenLine />, page: StylePage },
  rules: { label: "Rules", icon: <Scale />, page: RulesPage },
  knowledge: { label: "Knowledge", icon: <BookOpen />, page: KnowledgePage },
  jira: { label: "Jira", icon: <SquareKanban />, page: JiraPage },
  agents: { label: "Agents", icon: <Bot />, page: AgentsPage },
  activity: { label: "Activity", icon: <Activity />, page: ActivityPage },
  settings: { label: "Settings", icon: <Gear />, page: SettingsPage },
} as const;
type Key = keyof typeof PAGES;
const GROUPS: [string, Key[]][] = [["Work", ["overview", "replies", "jira", "people", "style", "rules", "insights"]], ["What Bobot knows", ["knowledge"]], ["System", ["agents", "activity", "settings"]]];
const here = (): Key => { const k = location.hash.slice(2).split("/")[0]; return k in PAGES ? (k as Key) : "overview"; };

export function App() {
  const [at, setAt] = useState<Key>(here);
  const [collapsed, setCollapsed] = useState(localStorage.getItem("bobot-rail") === "1");
  const { data, error, reload } = useApi<Overview>("/overview", 4000);
  useEffect(() => {
    const go = () => setAt(here());
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  useEffect(() => { document.title = `${PAGES[at].label} · Bobot`; }, [at]);
  const waiting = (data?.drafts.waiting ?? 0) + (data?.drafts.failed ?? 0) + (data?.drafts.unsure ?? 0);
  const Page = PAGES[at].page;
  if (error === NO_KEY) return (
    <main className="grid min-h-dvh place-items-center p-6">
      <EmptyState icon={<KeyRound />} title={NO_KEY}>
        Run “bobot open” in a terminal. If that opens another browser or Chrome profile, run “bobot open --print” and paste the link here.
      </EmptyState>
    </main>
  );
  return (
    <AppShell
      className="h-dvh"
      sidebar={
        <Sidebar product="Bobot" collapsed={collapsed} onCollapsedChange={(c) => { setCollapsed(c); localStorage.setItem("bobot-rail", c ? "1" : "0"); }}>
          {GROUPS.map(([label, keys]) => (
            <SidebarSection key={label} label={label}>
              {keys.map((k) => (
                <SidebarItem key={k} icon={PAGES[k].icon} label={PAGES[k].label} href={`#/${k}`} active={at === k} count={(k === "overview" ? (data?.needs ?? 0) + (data?.news ?? 0) : k === "replies" ? waiting : k === "agents" ? data?.blocked : k === "jira" ? data?.answers : 0) || undefined} />
              ))}
            </SidebarSection>
          ))}
        </Sidebar>
      }
      topbar={
        <TopBar breadcrumb={<Breadcrumb><BreadcrumbList><BreadcrumbItem><BreadcrumbPage>{PAGES[at].label}</BreadcrumbPage></BreadcrumbItem></BreadcrumbList></Breadcrumb>}>
          {error ? <Badge variant="bad" dot>Bobot is not running</Badge>
            : data?.active.length ? <Badge variant="info" dot>Working</Badge>
            : data && <Badge variant={data.settings.autopilot ? "good" : "default"} dot>{data.settings.autopilot ? "Autopilot on" : "Autopilot off"}</Badge>}
          <TopBarTools onNotifications={() => { location.hash = "#/overview"; }} notificationCount={(data?.needs ?? 0) + (data?.news ?? 0)} showTheme />
        </TopBar>
      }
    >
      <Page overview={data} refresh={reload} />
    </AppShell>
  );
}

export type PageProps = { overview: Overview | null; refresh: () => Promise<void> };
