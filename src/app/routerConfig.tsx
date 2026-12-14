import { NotFoundPage, RouteError } from '../components/app/RouteError'
import { lazy, Suspense, type ReactNode } from 'react'
import { createBrowserRouter, Navigate } from 'react-router-dom'

import { ProtectedRoute } from '../components/auth/ProtectedRoute'
import { AppShell } from '../layouts/AppShell/AppShell'
import { WorkspaceLayout } from '../layouts/WorkspaceLayout'
import { PageSkeleton } from '../components/ui/Skeleton'

const LoginPage = lazy(() => import('../pages/Login/LoginPage').then((m) => ({ default: m.LoginPage })))
const DashboardPage = lazy(() => import('../pages/Dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const CustomersPage = lazy(() => import('../pages/Customers/CustomersPage').then((m) => ({ default: m.CustomersPage })))
const NewCustomerPage = lazy(() => import('../pages/Customers/NewCustomerPage').then((m) => ({ default: m.NewCustomerPage })))
const CustomerProfilePage = lazy(() => import('../pages/CustomerProfile/CustomerProfilePage').then((m) => ({ default: m.CustomerProfilePage })))
const CreateShipmentPage = lazy(() => import('../pages/CreateShipment/CreateShipmentPage').then((m) => ({ default: m.CreateShipmentPage })))
const ShipmentDetailPage = lazy(() => import('../pages/ShipmentDetail/ShipmentDetailPage').then((m) => ({ default: m.ShipmentDetailPage })))
const ShipmentsPage = lazy(() => import('../pages/Shipments/ShipmentsPage').then((m) => ({ default: m.ShipmentsPage })))
const LoadsPage = lazy(() => import('../pages/Loads/LoadsPage').then((m) => ({ default: m.LoadsPage })))
const LoadDetailPage = lazy(() => import('../pages/LoadDetail/LoadDetailPage').then((m) => ({ default: m.LoadDetailPage })))
const LebanonArrivalPage = lazy(() => import('../pages/LebanonArrival/LebanonArrivalPage').then((m) => ({ default: m.LebanonArrivalPage })))
const DriversPage = lazy(() => import('../pages/Drivers/DriversPage').then((m) => ({ default: m.DriversPage })))
const DriverProfilePage = lazy(() => import('../pages/DriverProfile/DriverProfilePage').then((m) => ({ default: m.DriverProfilePage })))
const DeliveriesCollectionsPage = lazy(() => import('../pages/Deliveries/DeliveriesCollectionsPage').then((m) => ({ default: m.DeliveriesCollectionsPage })))
const TurkeyReceivingPage = lazy(() => import('../pages/TurkeyReceiving/TurkeyReceivingPage').then((m) => ({ default: m.TurkeyReceivingPage })))
const HandOverPage = lazy(() => import('../pages/HandOver/HandOverPage').then((m) => ({ default: m.HandOverPage })))
const MoneyOverviewPage = lazy(() => import('../pages/Money/MoneyOverviewPage').then((m) => ({ default: m.MoneyOverviewPage })))
const AccountsPage = lazy(() => import('../pages/Accounts/AccountsPage').then((m) => ({ default: m.AccountsPage })))
const DebtsPage = lazy(() => import('../pages/Debts/DebtsPage').then((m) => ({ default: m.DebtsPage })))
const AuditPage = lazy(() => import('../pages/Audit/AuditPage').then((m) => ({ default: m.AuditPage })))
const WhatsAppHistoryPage = lazy(() => import('../pages/WhatsAppHistory/WhatsAppHistoryPage').then((m) => ({ default: m.WhatsAppHistoryPage })))
const DataChecksPage = lazy(() => import('../pages/DataChecks/DataChecksPage').then((m) => ({ default: m.DataChecksPage })))
const CashboxesPage = lazy(() => import('../pages/Cashboxes/CashboxesPage').then((m) => ({ default: m.CashboxesPage })))
const ExpensesPage = lazy(() => import('../pages/Expenses/ExpensesPage').then((m) => ({ default: m.ExpensesPage })))
const SettlementsPage = lazy(() => import('../pages/Settlements/SettlementsPage').then((m) => ({ default: m.SettlementsPage })))
const EmployeesPage = lazy(() => import('../pages/Employees/EmployeesPage').then((m) => ({ default: m.EmployeesPage })))
const MerchantsPage = lazy(() => import('../pages/Merchants/MerchantsPage').then((m) => ({ default: m.MerchantsPage })))
const MerchantProfilePage = lazy(() =>
  import('../pages/Merchants/MerchantProfilePage').then((m) => ({ default: m.MerchantProfilePage })),
)
const MerchantPayablesPage = lazy(() =>
  import('../pages/Finance/MerchantPayablesPage').then((m) => ({ default: m.MerchantPayablesPage })),
)
const DailyCashboxPage = lazy(() =>
  import('../pages/Cashboxes/DailyCashboxPage').then((m) => ({ default: m.DailyCashboxPage })),
)
const ReportsOverviewPage = lazy(() => import('../pages/Reports/ReportsOverviewPage').then((m) => ({ default: m.ReportsOverviewPage })))
const ReportDetailPage = lazy(() => import('../pages/Reports/ReportDetailPage').then((m) => ({ default: m.ReportDetailPage })))
const SettingsPage = lazy(() => import('../pages/Settings/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const ImportCenterPage = lazy(() =>
  import('../pages/Import/ImportCenterPage').then((m) => ({ default: m.ImportCenterPage })),
)
const SystemFlowPage = lazy(() =>
  import('../pages/SystemFlow/SystemFlowPage').then((m) => ({ default: m.SystemFlowPage })),
)
const DepotPage = lazy(() => import('../pages/Depot/DepotPage').then((m) => ({ default: m.DepotPage })))
const WarehouseDistributionPage = lazy(() =>
  import('../pages/WarehouseDistribution/WarehouseDistributionPage').then((m) => ({ default: m.WarehouseDistributionPage })),
)
const CustomerOrdersPage = lazy(() =>
  import('../pages/CustomerOrders/CustomerOrdersPage').then((m) => ({ default: m.CustomerOrdersPage })),
)
const CustomerOrderDetailPage = lazy(() =>
  import('../pages/CustomerOrders/CustomerOrderDetailPage').then((m) => ({ default: m.CustomerOrderDetailPage })),
)
const TurkeyWorkspacePage = lazy(() =>
  import('../pages/Work/TurkeyWorkspacePage').then((m) => ({ default: m.TurkeyWorkspacePage })),
)
const LebanonWorkspacePage = lazy(() =>
  import('../pages/Work/LebanonWorkspacePage').then((m) => ({ default: m.LebanonWorkspacePage })),
)
const FinanceWorkspacePage = lazy(() =>
  import('../pages/Work/FinanceWorkspacePage').then((m) => ({ default: m.FinanceWorkspacePage })),
)
const PortalPage = lazy(() => import('../pages/Portal/PortalPage').then((m) => ({ default: m.PortalPage })))
const PaymentNoticesPage = lazy(() => import('../pages/PaymentNotices/PaymentNoticesPage').then((m) => ({ default: m.PaymentNoticesPage })))
const OrderWorkspacePage = lazy(() =>
  import('../pages/CustomerOrders/OrderWorkspacePage').then((m) => ({ default: m.OrderWorkspacePage })),
)

function PageFallback() {
  return <PageSkeleton />
}

function suspense(element: ReactNode) {
  return <Suspense fallback={<PageFallback />}>{element}</Suspense>
}

function protectedElement() {
  return (
    <ProtectedRoute>
      <AppShell />
    </ProtectedRoute>
  )
}

export const router = createBrowserRouter([
  {
    path: '/login',
    element: suspense(<LoginPage />),
  },
  {
    // The customer's own page: no staff menu around it.
    path: '/portal',
    errorElement: <RouteError />,
    element: <ProtectedRoute>{suspense(<PortalPage />)}</ProtectedRoute>,
  },
  {
    path: '/',
    element: protectedElement(),
    errorElement: <RouteError />,
    children: [
      {
        // Every page sits inside a section. The section draws its tab bar. Addresses are unchanged.
        element: <WorkspaceLayout />,
        children: [
      { index: true, element: suspense(<DashboardPage />) },
      { path: 'system-flow', element: suspense(<SystemFlowPage />) },
      {
        path: 'customers',
        children: [
          { index: true, element: suspense(<CustomersPage />) },
          { path: 'new', element: suspense(<NewCustomerPage />) },
          { path: ':id', element: suspense(<CustomerProfilePage />) },
        ],
      },
      { path: 'shipments', element: suspense(<ShipmentsPage />) },
      { path: 'shipments/new', element: suspense(<CreateShipmentPage />) },
      { path: 'shipments/:id', element: suspense(<ShipmentDetailPage />) },
      { path: 'turkey-receiving', element: suspense(<TurkeyReceivingPage />) },
      { path: 'loads', element: suspense(<LoadsPage />) },
      { path: 'loads/:id', element: suspense(<LoadDetailPage />) },
      { path: 'lebanon-arrival', element: suspense(<LebanonArrivalPage />) },
      { path: 'drivers', element: suspense(<DriversPage />) },
      { path: 'drivers/:id', element: suspense(<DriverProfilePage />) },
      { path: 'deliveries', element: suspense(<DeliveriesCollectionsPage />) },
      { path: 'warehouse-distribution', element: suspense(<WarehouseDistributionPage />) },
      { path: 'depot', element: suspense(<DepotPage />) },
      { path: 'collections', element: <Navigate to="/deliveries" replace /> },
      { path: 'expenses', element: suspense(<ExpensesPage />) },
      { path: 'merchant-payables', element: suspense(<MerchantPayablesPage />) },
          { path: 'money', element: suspense(<MoneyOverviewPage />) },
          { path: 'accounts', element: suspense(<AccountsPage />) },
          { path: 'debts', element: suspense(<DebtsPage />) },
          { path: 'cashboxes', element: suspense(<CashboxesPage />) },
          { path: 'cashboxes/daily', element: suspense(<DailyCashboxPage />) },
          { path: 'data-checks', element: suspense(<DataChecksPage />) },
          { path: 'hand-over', element: suspense(<HandOverPage />) },
          { path: 'payment-notices', element: suspense(<PaymentNoticesPage />) },
          { path: 'settlements', element: suspense(<SettlementsPage />) },
        
      { path: 'employees', element: suspense(<EmployeesPage />) },
      { path: 'merchants', element: suspense(<MerchantsPage />) },
      { path: 'merchants/:id', element: suspense(<MerchantProfilePage />) },
      { path: 'customer-orders', element: suspense(<CustomerOrdersPage />) },
      { path: 'customer-orders/:id', element: suspense(<CustomerOrderDetailPage />) },
      // Order Workspace preview (awaiting the owner's approval; the classic page above is unchanged).
      { path: 'customer-orders/:id/workspace', element: suspense(<OrderWorkspacePage />) },
      { path: 'work/turkey', element: suspense(<TurkeyWorkspacePage />) },
      { path: 'work/lebanon', element: suspense(<LebanonWorkspacePage />) },
      { path: 'work/finance', element: suspense(<FinanceWorkspacePage />) },
      { path: 'reports', element: suspense(<ReportsOverviewPage />) },
      { path: 'reports/:reportKey', element: suspense(<ReportDetailPage />) },
      { path: 'settings', element: suspense(<SettingsPage />) },
      { path: 'import-center', element: suspense(<ImportCenterPage />) },
      { path: 'audit', element: suspense(<AuditPage />) },
      { path: 'whatsapp-history', element: suspense(<WhatsAppHistoryPage />) },
      { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
