// Shim std::format pour NDK 26 qui n'a pas C++20 std::format dans libc++.
// Force-inclus via cppFlags dans build.gradle pour corriger graphicsConversions.h:71.
#pragma once
#include <string>
#include <sstream>

#ifndef __cpp_lib_format
namespace std {
  template <typename T>
  inline std::string format(const char*, const T& val) {
    std::ostringstream ss;
    ss << val;
    return ss.str();
  }
  template <typename T>
  inline std::string format(const std::string&, const T& val) {
    std::ostringstream ss;
    ss << val;
    return ss.str();
  }
}
#endif
