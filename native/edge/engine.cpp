#include <llama.h>
#include <vector>
#include <string>
#include <memory>
#include <mutex>
#include <cstring>
#include <iostream>

// One invocation at a time. No prompt files, network listeners or model tools.
extern "C" const char* kova_generate(const char* path, const char* input) {
    static std::mutex lock;
    std::unique_lock<std::mutex> guard(lock, std::try_to_lock);
    thread_local std::string result;
    if (!guard || !input || !path || std::strlen(input) > 24576) return nullptr;
    try {
        static std::once_flag start;
        std::call_once(start, []{ llama_backend_init(); });
        auto params = llama_model_default_params();
        params.n_gpu_layers = 99;
        std::unique_ptr<llama_model, decltype(&llama_model_free)> model(
            llama_model_load_from_file(path, params), llama_model_free);
        if (!model) return nullptr;
        const auto* vocab = llama_model_get_vocab(model.get());
        std::vector<llama_token> ids(3072);
        int n = 0;
        auto add = [&](const std::string& text, bool special){
            int count = llama_tokenize(vocab, text.data(), text.size(), ids.data()+n,
                                      ids.size()-n, false, special);
            if (count <= 0) return false;
            n += count;
            return true;
        };
        if (!add("<|im_start|>system\nYou are an offline drafting assistant. Use only provided text. No tool access. Never claim to have taken actions.<|im_end|>\n<|im_start|>user\n",true)
            || !add(input,false) || !add("<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\n",true)) return nullptr;
        auto options = llama_context_default_params();
        options.n_ctx = 4096;
        options.n_batch = 3072;
        options.n_threads = options.n_threads_batch = 4;
        std::unique_ptr<llama_context, decltype(&llama_free)> ctx(
            llama_init_from_model(model.get(),options),llama_free);
        if (!ctx) return nullptr;
        std::unique_ptr<llama_sampler,decltype(&llama_sampler_free)> sampler(
            llama_sampler_init_greedy(),llama_sampler_free);
        auto batch = llama_batch_get_one(ids.data(), n);
        llama_token token;
        result.clear();
        for(int i=0;i<768;++i){
            if(llama_decode(ctx.get(),batch))return nullptr;
            token=llama_sampler_sample(sampler.get(),ctx.get(),-1);
            if(llama_vocab_is_eog(vocab,token))break;
            char buffer[512];
            int size=llama_token_to_piece(vocab,token,buffer,sizeof(buffer),0,false);
            if(size<0)return nullptr;
            result.append(buffer,size);
            batch=llama_batch_get_one(&token,1);
        }
        return result.empty()?nullptr:result.c_str();
    } catch (...) {return nullptr;}
}
#ifdef KOVA_CLI
int main(int argc,char** argv){
    if(argc!=2)return 1;
    std::string input((std::istreambuf_iterator<char>(std::cin)),{});
    auto output=kova_generate(argv[1],input.c_str());
    if(!output)return 2;
    std::cout<<output;
}
#endif
#ifdef __ANDROID__
#include <jni.h>
extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_kovagpt_chat_KovaChatActivity_generateLocal(JNIEnv* env,jclass,jstring file,jbyteArray data){
    auto length=env->GetArrayLength(data);
    if(length>24576)return nullptr;
    std::vector<char> bytes(length+1);
    env->GetByteArrayRegion(data,0,length,reinterpret_cast<jbyte*>(bytes.data()));
    const char* path=env->GetStringUTFChars(file,nullptr);
    if(!path)return nullptr;
    const char* output=kova_generate(path,bytes.data());
    env->ReleaseStringUTFChars(file,path);
    if(!output)return nullptr;
    auto size=std::strlen(output);
    auto response=env->NewByteArray(size);
    if(response)env->SetByteArrayRegion(response,0,size,reinterpret_cast<const jbyte*>(output));
    return response;
}
#endif
