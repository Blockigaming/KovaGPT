import "@/routes/contact-support.css";
import { PublicShell } from "./PublicShell";

// This shell matches the public support landing page instead of the signed-in
// assistant layout. No search, navigation or FAQ action is enabled until the
// destination route has finished loading.
export function ContactSupportLoading() {
  return (
    <div data-kova-support-route-loading aria-busy="true">
      <p role="status" className="sr-only">
        Loading KovaGPT Support…
      </p>
      <div inert aria-hidden="true">
        <PublicShell fullWidthHeader decorativeMotion={false}>
          <main
            id="main-content"
            data-ui-reference="chatgpt-support-collections"
            className="mx-auto w-full max-w-5xl flex-1 px-5 pb-20 pt-10 sm:px-8 sm:pt-16"
          >
            <header className="mx-auto max-w-3xl text-center">
              <div className="mb-5 flex h-5 items-center justify-center gap-2">
                <span className="kova-support-loading-line h-3 w-28" />
                <span className="kova-support-loading-line h-3 w-20" />
              </div>
              <div className="kova-support-loading-title-frame mb-4 flex justify-center">
                <span className="kova-support-loading-title kova-support-loading-line" />
              </div>
              <div className="kova-support-loading-description flex flex-col items-center justify-center gap-2">
                <span className="kova-support-loading-line h-4 w-full max-w-96" />
                <span className="kova-support-loading-line kova-support-loading-description-second h-4 w-24" />
              </div>
              <div className="mx-auto mt-8 max-w-2xl">
                <div className="kova-support-loading-search h-14 rounded-full border border-border sm:h-16">
                  <span className="kova-support-loading-line size-5" />
                  <span className="kova-support-loading-line h-4 w-40 max-w-[65%]" />
                </div>
              </div>
              <div className="kova-support-popular mx-auto mt-4 hidden h-11 items-center justify-center gap-3 md:flex">
                <span className="kova-support-loading-line h-3 w-12" />
                <span className="kova-support-loading-line h-3 w-28" />
                <span className="kova-support-loading-line h-3 w-40" />
                <span className="kova-support-loading-line h-3 w-32" />
              </div>
            </header>
            <section className="kova-support-results mt-12 sm:mt-16">
              <div className="mb-5 flex h-7 items-center justify-between gap-3">
                <span className="kova-support-loading-line h-5 w-36" />
                <span className="kova-support-loading-line h-3 w-24" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 9 }, (_, index) => (
                  <div
                    key={index}
                    data-support-loading-topic
                    className="kova-support-topic flex min-w-0 flex-col rounded-2xl border border-border p-5 sm:p-6"
                  >
                    <div className="mb-4 flex items-center justify-between">
                      <span className="kova-support-loading-line size-6" />
                      <span className="kova-support-loading-line size-4" />
                    </div>
                    <span className="kova-support-loading-line h-4 w-32 max-w-full" />
                    <div className="mt-2 flex flex-col gap-2 py-1">
                      <span className="kova-support-loading-line h-3 w-full" />
                      <span className="kova-support-loading-line h-3 w-3/4" />
                    </div>
                    <span className="kova-support-loading-line mt-4 h-3 w-20" />
                  </div>
                ))}
              </div>
            </section>
            <section className="kova-support-contact mt-12 flex flex-col gap-6 rounded-2xl border border-border p-6 sm:mt-16 sm:flex-row sm:items-center sm:justify-between sm:p-8">
              <div className="flex w-full max-w-lg flex-col gap-3">
                <span className="kova-support-loading-line size-6" />
                <span className="kova-support-loading-line h-6 w-40" />
                <span className="kova-support-loading-line h-4 w-full" />
                <span className="kova-support-loading-line h-4 w-3/4" />
              </div>
              <div className="flex w-full shrink-0 flex-col gap-2 sm:w-44">
                <span className="kova-support-loading-line h-11 w-full" />
                <span className="kova-support-loading-line mx-auto h-3 w-20" />
              </div>
            </section>
            <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-3">
              {Array.from({ length: 4 }, (_, index) => (
                <span key={index} className="kova-support-loading-line h-3 w-24" />
              ))}
            </div>
          </main>
        </PublicShell>
      </div>
    </div>
  );
}
