import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["@libsql/client", "libsql"],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" }, // a memo carries its due bills, and a PDF one can be 1 MB
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    const scriptSrc =
      process.env.NODE_ENV !== "production"
        ? "'self' 'unsafe-inline' 'unsafe-eval'"
        : "'self' 'unsafe-inline'";
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy",
            value: `default-src 'self'; script-src ${scriptSrc}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`,
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Auth & admin
      { source: "/check_login", destination: "/login", permanent: true },
      { source: "/admin", destination: "/account", permanent: true },
      { source: "/admin/:path*", destination: "/account", permanent: true },

      // Services
      { source: "/service", destination: "/services/new", permanent: true },
      { source: "/create_service", destination: "/services", permanent: true },
      { source: "/service-list", destination: "/services", permanent: true },
      { source: "/edit-service/:id", destination: "/services/:id/edit", permanent: true },
      { source: "/update-service/:id", destination: "/services/:id/edit", permanent: true },
      { source: "/delete-service/:id", destination: "/services", permanent: true },

      // Items
      { source: "/item", destination: "/items/new", permanent: true },
      { source: "/create_item", destination: "/items", permanent: true },
      { source: "/item-list", destination: "/items", permanent: true },
      { source: "/edit-item/:id", destination: "/items/:id/edit", permanent: true },
      { source: "/update-item/:id", destination: "/items/:id/edit", permanent: true },
      { source: "/delete-item/:id", destination: "/items", permanent: true },
      { source: "/get-item-qty", destination: "/api/stock/qty", permanent: true },
      { source: "/sell-item", destination: "/stock/move", permanent: true },

      // Cars
      { source: "/car", destination: "/cars/new", permanent: true },
      { source: "/create_car", destination: "/cars", permanent: true },
      { source: "/car-list", destination: "/cars", permanent: true },
      { source: "/edit-car/:id", destination: "/cars/:id/edit", permanent: true },
      { source: "/update-car/:id", destination: "/cars/:id/edit", permanent: true },
      { source: "/delete-car/:id", destination: "/cars", permanent: true },

      // Staff (legacy "stuff")
      { source: "/stuff", destination: "/staff/new", permanent: true },
      { source: "/create_stuff", destination: "/staff", permanent: true },
      { source: "/stuff-list", destination: "/staff", permanent: true },
      { source: "/edit-stuff/:id", destination: "/staff/:id/edit", permanent: true },
      { source: "/update-stuff/:id", destination: "/staff/:id/edit", permanent: true },
      { source: "/delete-stuff/:id", destination: "/staff", permanent: true },

      // Sales & Dues
      { source: "/sale", destination: "/sales/new", permanent: true },
      { source: "/create_sale", destination: "/sales/new", permanent: true },
      { source: "/sales-list", destination: "/sales?tab=today", permanent: true },
      { source: "/sales-list-month", destination: "/sales?tab=by-service", permanent: true },
      { source: "/sales-list-previous", destination: "/sales?tab=range", permanent: true },
      { source: "/sales-list-all", destination: "/sales?tab=all", permanent: true },
      { source: "/edit-sale/:id", destination: "/sales", permanent: true },
      { source: "/delete-sale/:id", destination: "/sales", permanent: true },
      { source: "/dues-list", destination: "/dues", permanent: true },
      { source: "/dues-list-pending", destination: "/dues?filter=pending", permanent: true },
      { source: "/update_due/:id", destination: "/dues", permanent: true },

      // Expenses (legacy "cost")
      { source: "/cost", destination: "/expenses/new", permanent: true },
      { source: "/create_cost", destination: "/expenses/new", permanent: true },
      { source: "/costs-list", destination: "/expenses?tab=all", permanent: true },
      { source: "/costs-list-day", destination: "/expenses?tab=today", permanent: true },
      { source: "/costs-list-month", destination: "/expenses?tab=range", permanent: true },
      { source: "/edit-cost/:id", destination: "/expenses/:id/edit", permanent: true },
      { source: "/update-cost/:id", destination: "/expenses/:id/edit", permanent: true },
      { source: "/delete-cost/:id", destination: "/expenses", permanent: true },

      // Salary
      { source: "/salary/view", destination: "/salary/staff", permanent: true },
      { source: "/salary_report/:id", destination: "/salary/staff/:id", permanent: true },
      { source: "/create_salary", destination: "/salary/pay", permanent: true },
      { source: "/getSalaryInfo/:id", destination: "/api/salary/:id", permanent: true },
      { source: "/salary-list", destination: "/salary", permanent: true },
      { source: "/edit-salary/:id", destination: "/salary/:id/edit", permanent: true },
      { source: "/update-salary/:id", destination: "/salary/:id/edit", permanent: true },
      { source: "/delete-salary/:id", destination: "/salary", permanent: true },

      // Stock
      { source: "/create_stock", destination: "/stock/move", permanent: true },
      { source: "/stock_list", destination: "/stock", permanent: true },
      { source: "/edit_stock/:id", destination: "/stock", permanent: true },
      { source: "/update_stock/:id", destination: "/stock", permanent: true },
      { source: "/delete_stock/:id", destination: "/stock", permanent: true },
      { source: "/search_stock", destination: "/stock", permanent: true },

      // Estimate & Job Card
      { source: "/bill", destination: "/estimates/new", permanent: true },
      { source: "/job-card", destination: "/job-cards/new", permanent: true },
      { source: "/create_jobcard", destination: "/job-cards/new", permanent: true },
      { source: "/jobcard_list", destination: "/job-cards", permanent: true },
      { source: "/view_jobcard/:id", destination: "/job-cards/:id", permanent: true },
      { source: "/search_jobcard", destination: "/job-cards", permanent: true },
      { source: "/delete_jobcard/:id", destination: "/job-cards", permanent: true },

      // Statements
      { source: "/monthly-statement", destination: "/reports/monthly", permanent: true },
      { source: "/month-to-month-statement", destination: "/reports/month-to-month", permanent: true },
    ];
  },
};

export default nextConfig;
