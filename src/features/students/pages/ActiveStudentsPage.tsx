"use client";

import { useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Search, User } from "lucide-react";
import { studentsApi } from "@/features/students/api/studentsApi";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";

function paymentLabel(mode: string | null) {
  if (mode === "monthly") return "Mensal";
  if (mode === "one_time") return "Único";
  return "Não informado";
}

export function ActiveStudentsPage({ byClass = false }: { byClass?: boolean }) {
  const { status } = useSession();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["active-students", page, pageSize, search],
    queryFn: () => studentsApi.activeEnrollments({ page, pageSize, search }),
    enabled: status === "authenticated",
  });

  return (
    <section className="space-y-6">
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Voltar ao início
      </Link>
      <div>
        <h1 className="text-2xl font-semibold text-foreground">
          {byClass ? "Alunos por turma" : "Alunos ativos"}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {byClass
            ? "Todas as matrículas em turmas ativas. Um aluno aparece em cada turma em que está matriculado."
            : "Matrículas em turmas ativas, com a modalidade de pagamento de cada aluno."}
        </p>
      </div>
      <form className="flex max-w-xl gap-2" onSubmit={(event) => {
        event.preventDefault();
        setPage(1);
        setSearch(searchInput.trim());
      }}>
        <Input
          aria-label="Buscar aluno, turma ou pedido"
          placeholder="Buscar aluno, turma ou pedido"
          value={searchInput}
          onChange={(event) => setSearchInput(event.target.value)}
        />
        <Button type="submit"><Search className="h-4 w-4" /> Buscar</Button>
      </form>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_110px_110px] gap-4 border-b border-border bg-muted/40 px-5 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground sm:grid">
          <span>Aluno</span>
          <span>Turma</span>
          <span>Pagamento</span>
          <span>Pedido</span>
        </div>
        {isLoading || status === "loading" ? (
          <p className="p-5 text-sm text-muted-foreground">Carregando alunos...</p>
        ) : isError ? (
          <p className="p-5 text-sm text-destructive">Não foi possível carregar os alunos.</p>
        ) : !data?.results.length ? (
          <p className="p-5 text-sm text-muted-foreground">
            {search ? "Nenhum aluno encontrado." : "Nenhum aluno em turma ativa."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {data.results.map((enrollment) => (
              <li
                key={enrollment.id}
                className="grid gap-2 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_110px_110px] sm:items-center sm:gap-4"
              >
                <Link
                  href={`/classes/${enrollment.turma.id}?matricula=${enrollment.id}`}
                  className="flex min-w-0 items-center gap-3 rounded-md font-medium text-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted">
                    <User className="h-4 w-4" />
                  </span>
                  <span className="truncate">{enrollment.student.full_name}</span>
                </Link>
                <span className="text-sm text-muted-foreground">{enrollment.turma.name}</span>
                <span className="text-sm text-foreground">{paymentLabel(enrollment.payment_mode)}</span>
                {enrollment.order_id ? (
                  <Link href={`/orders/${enrollment.order_id}`} className="text-sm font-medium text-primary hover:underline">
                    Pedido #{enrollment.order_id}
                  </Link>
                ) : (
                  <span className="text-sm text-muted-foreground">Sem pedido</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {data && data.count > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>{data.count} matrículas · página {page} de {Math.ceil(data.count / pageSize)}</span>
          <div className="flex items-center gap-2">
            <label htmlFor="active-students-page-size">Por página</label>
            <select
              id="active-students-page-size"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
              className="h-9 rounded-md border border-border bg-background px-2 text-sm"
            >
              {[20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
            <Button type="button" variant="outline" disabled={!data.previous} onClick={() => setPage((value) => value - 1)}>Anterior</Button>
            <Button type="button" variant="outline" disabled={!data.next} onClick={() => setPage((value) => value + 1)}>Próxima</Button>
          </div>
        </div>
      )}
    </section>
  );
}
