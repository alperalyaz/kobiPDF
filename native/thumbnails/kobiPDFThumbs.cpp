// Windows Explorer thumbnail provider for PDF files, shipped inside the kobiPDF Store package.
//
// Explorer (through the package's COM surrogate) hands us the file as an IStream. The bytes are read
// on the calling thread, then the first page is drawn with the built-in Windows.Data.Pdf renderer on a
// separate multithreaded-apartment thread, so no COM object crosses apartments. A file that cannot be
// drawn (encrypted, damaged, too large, too slow) returns an error and Explorer keeps the plain icon.
//
// Build with build.cmd. Defining KOBI_STUB builds a test version that returns a plain orange square,
// used to check that Explorer calls the packaged handler at all.

#include <windows.h>
#include <shlwapi.h>
#include <thumbcache.h>
#include <wincodec.h>

#include <atomic>
#include <chrono>
#include <condition_variable>
#include <memory>
#include <mutex>
#include <new>
#include <thread>
#include <vector>

#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Data.Pdf.h>
#include <winrt/Windows.Storage.Streams.h>
#include <winrt/Windows.UI.h>

// {2530A86F-87EF-48B7-98B5-B0E0D52CB1E1}: must match scripts/appx-thumbnails.cjs. Never change it.
static const CLSID CLSID_KobiPdfThumbnail = {
    0x2530a86f, 0x87ef, 0x48b7, {0x98, 0xb5, 0xb0, 0xe0, 0xd5, 0x2c, 0xb1, 0xe1}};

static const ULONGLONG kMaxFileBytes = 200ull * 1024 * 1024;
static const auto kRenderTimeout = std::chrono::seconds(20);

// Live objects, server locks and running render threads; the DLL stays loaded while any is non-zero.
static std::atomic<long> g_refs{0};

static HRESULT CreateDib(UINT width, UINT height, HBITMAP *bitmap, void **bits) {
    BITMAPINFO info = {};
    info.bmiHeader.biSize = sizeof(info.bmiHeader);
    info.bmiHeader.biWidth = static_cast<LONG>(width);
    info.bmiHeader.biHeight = -static_cast<LONG>(height);  // top-down rows
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB;
    *bitmap = CreateDIBSection(nullptr, &info, DIB_RGB_COLORS, bits, nullptr, 0);
    return *bitmap ? S_OK : E_OUTOFMEMORY;
}

#ifndef KOBI_STUB

// Decodes the PNG that Windows.Data.Pdf produced into a 32-bit top-down DIB.
static HRESULT PngToBitmap(const std::vector<uint8_t> &png, HBITMAP *result) {
    IWICImagingFactory *factory = nullptr;
    IStream *stream = nullptr;
    IWICBitmapDecoder *decoder = nullptr;
    IWICBitmapFrameDecode *frame = nullptr;
    IWICFormatConverter *converter = nullptr;
    HBITMAP bitmap = nullptr;

    HRESULT hr = CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER,
                                  IID_PPV_ARGS(&factory));
    if (SUCCEEDED(hr)) {
        stream = SHCreateMemStream(png.data(), static_cast<UINT>(png.size()));
        hr = stream ? S_OK : E_OUTOFMEMORY;
    }
    if (SUCCEEDED(hr))
        hr = factory->CreateDecoderFromStream(stream, nullptr, WICDecodeMetadataCacheOnDemand, &decoder);
    if (SUCCEEDED(hr)) hr = decoder->GetFrame(0, &frame);
    if (SUCCEEDED(hr)) hr = factory->CreateFormatConverter(&converter);
    if (SUCCEEDED(hr))
        hr = converter->Initialize(frame, GUID_WICPixelFormat32bppBGRA, WICBitmapDitherTypeNone, nullptr,
                                   0.0, WICBitmapPaletteTypeCustom);
    UINT width = 0, height = 0;
    if (SUCCEEDED(hr)) hr = converter->GetSize(&width, &height);
    if (SUCCEEDED(hr) && (width == 0 || height == 0)) hr = E_FAIL;
    void *bits = nullptr;
    if (SUCCEEDED(hr)) hr = CreateDib(width, height, &bitmap, &bits);
    if (SUCCEEDED(hr))
        hr = converter->CopyPixels(nullptr, width * 4, width * height * 4, static_cast<BYTE *>(bits));
    if (SUCCEEDED(hr)) {
        // The page is drawn on white, so every pixel is opaque.
        BYTE *p = static_cast<BYTE *>(bits);
        for (UINT i = 0; i < width * height; ++i) p[i * 4 + 3] = 0xFF;
        *result = bitmap;
        bitmap = nullptr;
    }

    if (bitmap) DeleteObject(bitmap);
    if (converter) converter->Release();
    if (frame) frame->Release();
    if (decoder) decoder->Release();
    if (stream) stream->Release();
    if (factory) factory->Release();
    return hr;
}

// Draws page 1 so that its longer side is `size` pixels. Runs on its own MTA thread.
static HRESULT RenderFirstPage(const std::vector<uint8_t> &pdf, UINT size, HBITMAP *result) {
    using namespace winrt;
    using namespace winrt::Windows::Data::Pdf;
    using namespace winrt::Windows::Storage::Streams;

    InMemoryRandomAccessStream input;
    {
        DataWriter writer(input);
        writer.WriteBytes(array_view<const uint8_t>(pdf.data(), pdf.data() + pdf.size()));
        writer.StoreAsync().get();
        writer.DetachStream();
    }
    input.Seek(0);

    PdfDocument document = PdfDocument::LoadFromStreamAsync(input).get();
    if (document.PageCount() == 0) return E_FAIL;
    PdfPage page = document.GetPage(0);
    const auto pageSize = page.Size();
    if (!(pageSize.Width >= 1.0f && pageSize.Height >= 1.0f)) return E_FAIL;

    const double scale = static_cast<double>(size) / (pageSize.Width > pageSize.Height ? pageSize.Width : pageSize.Height);
    UINT width = static_cast<UINT>(pageSize.Width * scale + 0.5);
    UINT height = static_cast<UINT>(pageSize.Height * scale + 0.5);
    if (width < 1) width = 1;
    if (height < 1) height = 1;

    PdfPageRenderOptions options;
    options.DestinationWidth(width);
    options.DestinationHeight(height);
    options.BackgroundColor(winrt::Windows::UI::Color{0xFF, 0xFF, 0xFF, 0xFF});

    InMemoryRandomAccessStream output;
    page.RenderToStreamAsync(output, options).get();

    const uint32_t length = static_cast<uint32_t>(output.Size());
    if (length == 0) return E_FAIL;
    std::vector<uint8_t> png(length);
    DataReader reader(output.GetInputStreamAt(0));
    reader.LoadAsync(length).get();
    reader.ReadBytes(png);

    return PngToBitmap(png, result);
}

// Shared between GetThumbnail and the render thread, which may outlive a timed-out call.
struct RenderJob {
    std::mutex lock;
    std::condition_variable done_signal;
    bool done = false;
    HRESULT hr = E_FAIL;
    HBITMAP bitmap = nullptr;
    bool abandoned = false;
};

static HRESULT RenderWithTimeout(std::shared_ptr<std::vector<uint8_t>> pdf, UINT size, HBITMAP *result) {
    auto job = std::make_shared<RenderJob>();
    ++g_refs;
    try {
        std::thread([job, pdf, size]() {
            HRESULT hr = E_FAIL;
            HBITMAP bitmap = nullptr;
            try {
                winrt::init_apartment(winrt::apartment_type::multi_threaded);
                try {
                    hr = RenderFirstPage(*pdf, size, &bitmap);
                } catch (const winrt::hresult_error &e) {
                    hr = e.code();
                } catch (...) {
                    hr = E_FAIL;
                }
                winrt::uninit_apartment();
            } catch (...) {
                hr = E_FAIL;
            }
            {
                std::lock_guard<std::mutex> guard(job->lock);
                if (job->abandoned) {
                    if (bitmap) DeleteObject(bitmap);
                } else {
                    job->hr = hr;
                    job->bitmap = bitmap;
                }
                job->done = true;
            }
            job->done_signal.notify_all();
            --g_refs;
        }).detach();
    } catch (...) {
        --g_refs;
        return E_FAIL;
    }

    std::unique_lock<std::mutex> guard(job->lock);
    if (!job->done_signal.wait_for(guard, kRenderTimeout, [&job] { return job->done; })) {
        job->abandoned = true;
        return HRESULT_FROM_WIN32(ERROR_TIMEOUT);
    }
    if (FAILED(job->hr)) return job->hr;
    *result = job->bitmap;
    return S_OK;
}

#endif  // !KOBI_STUB

class PdfThumbnailProvider final : public IInitializeWithStream, public IThumbnailProvider {
public:
    PdfThumbnailProvider() { ++g_refs; }

    // IUnknown
    IFACEMETHODIMP QueryInterface(REFIID riid, void **ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IInitializeWithStream) {
            *ppv = static_cast<IInitializeWithStream *>(this);
        } else if (riid == IID_IThumbnailProvider) {
            *ppv = static_cast<IThumbnailProvider *>(this);
        } else {
            *ppv = nullptr;
            return E_NOINTERFACE;
        }
        AddRef();
        return S_OK;
    }
    IFACEMETHODIMP_(ULONG) AddRef() override { return ++refs_; }
    IFACEMETHODIMP_(ULONG) Release() override {
        const ULONG left = --refs_;
        if (left == 0) delete this;
        return left;
    }

    // IInitializeWithStream: copy the whole file now, on Explorer's thread.
    IFACEMETHODIMP Initialize(IStream *stream, DWORD) override {
        if (!stream) return E_INVALIDARG;
        if (pdf_) return HRESULT_FROM_WIN32(ERROR_ALREADY_INITIALIZED);
        STATSTG stat = {};
        HRESULT hr = stream->Stat(&stat, STATFLAG_NONAME);
        if (FAILED(hr)) return hr;
        if (stat.cbSize.QuadPart == 0 || stat.cbSize.QuadPart > kMaxFileBytes) return E_FAIL;
        try {
            auto bytes = std::make_shared<std::vector<uint8_t>>(static_cast<size_t>(stat.cbSize.QuadPart));
            size_t filled = 0;
            while (filled < bytes->size()) {
                ULONG read = 0;
                const ULONG want = static_cast<ULONG>(
                    (bytes->size() - filled) > (1u << 20) ? (1u << 20) : (bytes->size() - filled));
                hr = stream->Read(bytes->data() + filled, want, &read);
                if (FAILED(hr)) return hr;
                if (read == 0) break;
                filled += read;
            }
            if (filled < 5) return E_FAIL;
            bytes->resize(filled);
            pdf_ = bytes;
        } catch (...) {
            return E_OUTOFMEMORY;
        }
        return S_OK;
    }

    // IThumbnailProvider
    IFACEMETHODIMP GetThumbnail(UINT cx, HBITMAP *bitmap, WTS_ALPHATYPE *alpha) override {
        if (!bitmap || !alpha) return E_POINTER;
        *bitmap = nullptr;
        *alpha = WTSAT_RGB;
        if (!pdf_) return E_UNEXPECTED;
        if (cx == 0) return E_INVALIDARG;
#ifdef KOBI_STUB
        void *bits = nullptr;
        HRESULT hr = CreateDib(cx, cx, bitmap, &bits);
        if (SUCCEEDED(hr)) {
            DWORD *p = static_cast<DWORD *>(bits);
            for (UINT i = 0; i < cx * cx; ++i) p[i] = 0xFFFF8C00;  // orange
        }
        return hr;
#else
        return RenderWithTimeout(pdf_, cx, bitmap);
#endif
    }

private:
    ~PdfThumbnailProvider() { --g_refs; }
    std::atomic<ULONG> refs_{1};
    std::shared_ptr<std::vector<uint8_t>> pdf_;
};

class ClassFactory final : public IClassFactory {
public:
    IFACEMETHODIMP QueryInterface(REFIID riid, void **ppv) override {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_IClassFactory) {
            *ppv = static_cast<IClassFactory *>(this);
            AddRef();
            return S_OK;
        }
        *ppv = nullptr;
        return E_NOINTERFACE;
    }
    // The factory is a static object; its lifetime is the DLL's.
    IFACEMETHODIMP_(ULONG) AddRef() override { return 2; }
    IFACEMETHODIMP_(ULONG) Release() override { return 1; }

    IFACEMETHODIMP CreateInstance(IUnknown *outer, REFIID riid, void **ppv) override {
        if (!ppv) return E_POINTER;
        *ppv = nullptr;
        if (outer) return CLASS_E_NOAGGREGATION;
        PdfThumbnailProvider *provider = new (std::nothrow) PdfThumbnailProvider();
        if (!provider) return E_OUTOFMEMORY;
        const HRESULT hr = provider->QueryInterface(riid, ppv);
        provider->Release();
        return hr;
    }
    IFACEMETHODIMP LockServer(BOOL lock) override {
        if (lock) ++g_refs; else --g_refs;
        return S_OK;
    }
};

static ClassFactory g_factory;

STDAPI DllGetClassObject(REFCLSID clsid, REFIID riid, void **ppv) {
    if (!ppv) return E_POINTER;
    *ppv = nullptr;
    if (clsid != CLSID_KobiPdfThumbnail) return CLASS_E_CLASSNOTAVAILABLE;
    return g_factory.QueryInterface(riid, ppv);
}

STDAPI DllCanUnloadNow() { return g_refs.load() == 0 ? S_OK : S_FALSE; }

BOOL APIENTRY DllMain(HMODULE module, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) DisableThreadLibraryCalls(module);
    return TRUE;
}
