#include "voxcpm2_runtime.h"
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <unistd.h>
#include <csignal>
static volatile sig_atomic_t interrupted=0;

// stdin: byte counts then UTF-8 and mono s16le. stdout: length-prefixed PCM.
int main(int argc, char** argv) {
    if (argc!=3) return 1;
    FILE* out=fdopen(dup(STDOUT_FILENO),"wb");
    dup2(STDERR_FILENO,STDOUT_FILENO);
    std::signal(SIGUSR1, [](int){ interrupted=1; });
    ggml_time_init();
    VoxCPM2Runtime runtime;
    if (!runtime.init(argv[1],argv[2],-1,true)) std::_Exit(2);
    fputc(1,out); fflush(out);
    uint32_t header[3];
    while(fread(header,4,3,stdin)==3) {
        interrupted=0;
        if(header[0]>16000 || header[1]>480000 || header[1]%2) break;
        std::string text(header[0],0);
        std::vector<int16_t> pcm(header[1]/2);
        if(fread(text.data(),1,text.size(),stdin)!=text.size() ||
           fread(pcm.data(),2,pcm.size(),stdin)!=pcm.size()) break;
        std::vector<float> ref;
        for(auto x:pcm) ref.push_back(x/32768.f);
        VoxCPM2GenerateParams p;
        p.reference_sample_rate=16000;
        p.seed=42;
        p.max_steps=200;
        p.inference_timesteps=header[2];
        bool ok=runtime.generate_with_clone_streaming(text,ref,[out](const std::vector<float>& chunk,bool){
            if(interrupted) return false;
            if(chunk.empty()) return true;
            uint32_t n=chunk.size()*2;
            std::vector<int16_t> samples;
            samples.reserve(chunk.size());
            for(float x:chunk) samples.push_back(std::clamp(x,-1.f,1.f)*32767);
            fwrite(&n,4,1,out);
            fwrite(samples.data(),1,n,out);
            return fflush(out)==0;
        },p);
        int32_t end=ok?0:-1;
        fwrite(&end,4,1,out);
        fflush(out);
    }
    std::_Exit(0);
}
