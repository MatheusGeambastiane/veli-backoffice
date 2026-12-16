import { httpClient } from "@/shared/lib/http/http";
import type { Student } from "@/features/students/types/student";

export type ActiveEnrollment = {
  id: number;
  student: { id: number; full_name: string };
  turma: { id: number; name: string };
  order_id: number | null;
  payment_mode: string | null;
  status: string;
};

export type ActiveEnrollmentsResponse = {
  count: number;
  next: string | null;
  previous: string | null;
  results: ActiveEnrollment[];
};

export const studentsApi = {
  list: () => httpClient.get<Student[]>("/api/students"),
  activeEnrollments: (params: { page: number; pageSize: number; search: string }) => {
    const query = new URLSearchParams({
      page: String(params.page),
      page_size: String(params.pageSize),
    });
    if (params.search) query.set("search", params.search);
    return httpClient.get<ActiveEnrollmentsResponse>(
      `/dashboard/subscriptions/active-students/?${query.toString()}`,
    );
  },
};
